use std::cmp::min;

/// Maximum UTF-16 code units sent to the spellchecker per chunk.
pub const DEFAULT_CHUNK_UTF16_LIMIT: usize = 32_000;

/// Masks ignored Markdown syntax with ASCII spaces while strictly preserving
/// the exact UTF-16 code unit length and line-break positions of `text`.
///
/// This guarantees that any UTF-16 `(start, length)` spelling error reported
/// on the returned string maps 1:1 onto the original string and JS `<textarea>`.
pub fn mask_markdown_for_spellcheck(text: &str, ignore_markdown_syntax: bool) -> String {
    if !ignore_markdown_syntax || text.is_empty() {
        return text.to_string();
    }

    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let n = chars.len();
    let mut mask = vec![false; n];

    // Precompute line boundaries as char-index slices `[start, end)` (excluding `\n`).
    let mut lines: Vec<(usize, usize)> = Vec::new();
    let mut line_start = 0;
    for (i, &(_, ch)) in chars.iter().enumerate() {
        if ch == '\n' {
            lines.push((line_start, i));
            line_start = i + 1;
        }
    }
    if line_start <= n {
        lines.push((line_start, n));
    }

    // Track lines fully masked by block-level rules so inline rules skip them.
    let mut line_idx = 0;

    // 1. YAML frontmatter at document start.
    if lines.len() >= 2 && is_frontmatter_open(&chars, lines[0]) {
        if let Some(close_line) = (1..lines.len()).find(|&li| is_frontmatter_close(&chars, lines[li]))
        {
            for &(ls, le) in &lines[0..=close_line] {
                mark_range(&mut mask, ls, le);
            }
            line_idx = close_line + 1;
        }
    }

    // 2. Fenced code blocks, indented code blocks, and reference link definitions.
    let mut in_fence: Option<(char, usize)> = None;
    let mut prev_blank = true;
    let mut prev_indented_code = false;

    while line_idx < lines.len() {
        let (ls, le) = lines[line_idx];
        let trimmed_end = trim_trailing_cr(&chars, ls, le);

        if let Some((fence_char, fence_len)) = in_fence {
            mark_range(&mut mask, ls, le);
            if is_closing_fence(&chars, ls, trimmed_end, fence_char, fence_len) {
                in_fence = None;
            }
            prev_blank = false;
            prev_indented_code = false;
            line_idx += 1;
            continue;
        }

        if let Some((fence_char, fence_len)) = parse_opening_fence(&chars, ls, trimmed_end) {
            mark_range(&mut mask, ls, le);
            in_fence = Some((fence_char, fence_len));
            prev_blank = false;
            prev_indented_code = false;
            line_idx += 1;
            continue;
        }

        let blank = is_blank_line(&chars, ls, trimmed_end);
        if blank {
            prev_blank = true;
            prev_indented_code = false;
            line_idx += 1;
            continue;
        }

        if (prev_blank || prev_indented_code) && is_indented_code_line(&chars, ls, trimmed_end) {
            mark_range(&mut mask, ls, le);
            prev_blank = false;
            prev_indented_code = true;
            line_idx += 1;
            continue;
        }

        if is_reference_link_definition(&chars, ls, trimmed_end) {
            mark_range(&mut mask, ls, le);
            prev_blank = false;
            prev_indented_code = false;
            line_idx += 1;
            continue;
        }

        prev_blank = false;
        prev_indented_code = false;
        line_idx += 1;
    }

    // 3. Inline & spanning constructs (HTML comments/raw blocks, LaTeX, inline code,
    //    HTML tags, autolinks, link/image destinations, ref links, bare URLs, emails).
    let mut i = 0;
    while i < n {
        if mask[i] {
            i += 1;
            continue;
        }

        let ch = chars[i].1;

        // Backslash escape: skip the next character only when checking delimiters.
        if ch == '\\' && i + 1 < n {
            i += 2;
            continue;
        }

        // HTML comment <!-- ... -->
        if ch == '<' && starts_with_str(&chars, i, "<!--") {
            let end = find_str(&chars, i + 4, "-->")
                .map(|pos| pos + 3)
                .unwrap_or(n);
            mark_range(&mut mask, i, end);
            i = end;
            continue;
        }

        // Raw HTML blocks: <script>, <style>, <pre>, <code>
        if ch == '<' {
            if let Some(end) = match_raw_html_block(&chars, i) {
                mark_range(&mut mask, i, end);
                i = end;
                continue;
            }
            // Autolink <https://...>, <http://...>, <mailto:...>, <user@domain.tld>
            if let Some(end) = match_autolink(&chars, i) {
                mark_range(&mut mask, i, end);
                i = end;
                continue;
            }
            // Inline HTML tag </?tag ...>
            if let Some(end) = match_html_tag(&chars, i) {
                mark_range(&mut mask, i, end);
                i = end;
                continue;
            }
        }

        // Inline code span (exact run of N backticks, not crossing blank line).
        if ch == '`' {
            let run = count_repeated(&chars, i, '`');
            if let Some(close_start) = find_matching_backticks(&chars, &mask, i + run, run) {
                let end = close_start + run;
                mark_range(&mut mask, i, end);
                i = end;
                continue;
            }
            i += run;
            continue;
        }

        // LaTeX display math $$...$$
        if ch == '$' && i + 1 < n && chars[i + 1].1 == '$' && !is_escaped(&chars, i) {
            if let Some(close_start) = find_closing_double_dollar(&chars, &mask, i + 2) {
                let end = close_start + 2;
                mark_range(&mut mask, i, end);
                i = end;
                continue;
            }
            i += 2;
            continue;
        }

        // LaTeX inline math $...$ (avoiding currency like "$5 and $10").
        if ch == '$' && !is_escaped(&chars, i) {
            if let Some(end) = match_inline_latex(&chars, &mask, i) {
                mark_range(&mut mask, i, end);
                i = end;
                continue;
            }
            i += 1;
            continue;
        }

        // Footnote reference or definition [^id]
        if ch == '[' && i + 1 < n && chars[i + 1].1 == '^' {
            if let Some(end) = match_footnote(&chars, i) {
                mark_range(&mut mask, i, end);
                i = end;
                continue;
            }
        }

        // Markdown link/image destination `[text](url)` or reference `[text][ref-id]`.
        // Keeps visible link/alt text unmasked so prose is still checked.
        if ch == ']' {
            if i + 1 < n && chars[i + 1].1 == '(' {
                if let Some(end) = match_paren_destination(&chars, i + 1) {
                    mark_range(&mut mask, i + 1, end);
                    i = end;
                    continue;
                }
            } else if i + 1 < n && chars[i + 1].1 == '[' {
                if let Some(end) = match_ref_id_bracket(&chars, i + 1) {
                    mark_range(&mut mask, i + 1, end);
                    i = end;
                    continue;
                }
            }
        }

        // Bare URLs: https://, http://, mailto:, mdimg://, www.
        if let Some(end) = match_bare_url(&chars, i) {
            mark_range(&mut mask, i, end);
            i = end;
            continue;
        }

        // Bare email addresses: user@domain.tld
        if let Some(end) = match_email(&chars, &mask, i) {
            mark_range(&mut mask, i, end);
            i = end;
            continue;
        }

        i += 1;
    }

    // 4. Flanking underscore emphasis delimiters (`_word_`, `__word__`),
    //    preserving intra-word underscores like `snake_case`.
    let mut k = 0;
    while k < n {
        if !mask[k] && chars[k].1 == '_' {
            let run = count_repeated(&chars, k, '_');
            let before = if k == 0 || mask[k - 1] {
                None
            } else {
                Some(chars[k - 1].1)
            };
            let after = if k + run >= n || mask[k + run] {
                None
            } else {
                Some(chars[k + run].1)
            };
            let left_flank = before
                .map(|c| c.is_whitespace() || matches!(c, '(' | '[' | '{' | '"' | '\'' | '*' | '~'))
                .unwrap_or(true);
            let right_flank = after
                .map(|c| {
                    c.is_whitespace()
                        || matches!(
                            c,
                            ')' | ']' | '}' | '"' | '\'' | '.' | ',' | ';' | ':' | '!' | '?' | '*' | '~'
                        )
                })
                .unwrap_or(true);
            if left_flank || right_flank {
                mark_range(&mut mask, k, k + run);
            }
            k += run;
            continue;
        }
        k += 1;
    }

    // Reconstruct output preserving exact UTF-16 code unit count & line endings.
    let mut out = String::with_capacity(text.len());
    for (idx, &(_, ch)) in chars.iter().enumerate() {
        if mask[idx] && ch != '\n' && ch != '\r' {
            for _ in 0..ch.len_utf16() {
                out.push(' ');
            }
        } else {
            out.push(ch);
        }
    }
    out
}

/// Converts a UTF-16 `(start, len)` span into UTF-8 byte offsets within `text`.
pub fn utf16_span_to_utf8(
    text: &str,
    start_utf16: usize,
    len_utf16: usize,
) -> Option<(usize, usize)> {
    let end_utf16 = start_utf16.checked_add(len_utf16)?;
    let mut utf16_pos = 0usize;
    let mut byte_start = None;
    let mut byte_end = None;

    for (byte_idx, ch) in text.char_indices() {
        if utf16_pos == start_utf16 && byte_start.is_none() {
            byte_start = Some(byte_idx);
        }
        if utf16_pos == end_utf16 && byte_end.is_none() {
            byte_end = Some(byte_idx);
            break;
        }
        utf16_pos += ch.len_utf16();
    }

    if utf16_pos == start_utf16 && byte_start.is_none() {
        byte_start = Some(text.len());
    }
    if utf16_pos == end_utf16 && byte_end.is_none() {
        byte_end = Some(text.len());
    }

    let s = byte_start?;
    let e = byte_end?;
    if s <= e && text.is_char_boundary(s) && text.is_char_boundary(e) {
        Some((s, e))
    } else {
        None
    }
}

/// Extracts the word at `(start_utf16, len_utf16)` from the original text and
/// trims any flanking Markdown formatting markers (`*`, `_`, `~`, `` ` ``) so
/// replacing the word never eats surrounding delimiters.
pub fn trim_markdown_edge_delimiters(
    text: &str,
    start_utf16: usize,
    len_utf16: usize,
) -> Option<(usize, usize, String)> {
    let (byte_start, byte_end) = utf16_span_to_utf8(text, start_utf16, len_utf16)?;
    let raw = text.get(byte_start..byte_end)?;
    if raw.is_empty() {
        return None;
    }

    let is_delim = |c: char| matches!(c, '*' | '_' | '~' | '`');
    let mut lead_utf16 = 0usize;
    let mut lead_bytes = 0usize;
    for ch in raw.chars() {
        if is_delim(ch) {
            lead_utf16 += ch.len_utf16();
            lead_bytes += ch.len_utf8();
        } else {
            break;
        }
    }

    if lead_bytes >= raw.len() {
        return None;
    }

    let mut trail_utf16 = 0usize;
    let mut trail_bytes = 0usize;
    for ch in raw[lead_bytes..].chars().rev() {
        if is_delim(ch) {
            trail_utf16 += ch.len_utf16();
            trail_bytes += ch.len_utf8();
        } else {
            break;
        }
    }

    let trimmed_bytes_end = raw.len().saturating_sub(trail_bytes);
    if lead_bytes >= trimmed_bytes_end {
        return None;
    }

    let word = raw[lead_bytes..trimmed_bytes_end].to_string();
    let trimmed_start = start_utf16 + lead_utf16;
    let trimmed_len = len_utf16.saturating_sub(lead_utf16 + trail_utf16);
    if word.is_empty() || trimmed_len == 0 {
        return None;
    }

    Some((trimmed_start, trimmed_len, word))
}

/// Splits `text` into `(byte_start, byte_end, utf16_base_offset)` chunks of at
/// most `max_utf16_units`, preferring newline boundaries when possible.
pub fn chunk_utf16_ranges(text: &str, max_utf16_units: usize) -> Vec<(usize, usize, usize)> {
    if text.is_empty() {
        return Vec::new();
    }
    let limit = max_utf16_units.max(16);
    let mut ranges = Vec::new();

    let mut chunk_byte_start = 0usize;
    let mut chunk_utf16_base = 0usize;
    let mut chunk_utf16_len = 0usize;

    let mut last_nl_byte_end: Option<usize> = None;
    let mut last_nl_utf16_len: usize = 0;

    for (byte_idx, ch) in text.char_indices() {
        let ch_u16 = ch.len_utf16();
        if chunk_utf16_len > 0 && chunk_utf16_len + ch_u16 > limit {
            if let Some(nl_end) = last_nl_byte_end {
                if nl_end > chunk_byte_start {
                    ranges.push((chunk_byte_start, nl_end, chunk_utf16_base));
                    let consumed_u16 = last_nl_utf16_len;
                    chunk_byte_start = nl_end;
                    chunk_utf16_base += consumed_u16;
                    chunk_utf16_len = chunk_utf16_len.saturating_sub(consumed_u16);
                    last_nl_byte_end = None;
                    last_nl_utf16_len = 0;
                }
            }
            if chunk_utf16_len + ch_u16 > limit && byte_idx > chunk_byte_start {
                ranges.push((chunk_byte_start, byte_idx, chunk_utf16_base));
                chunk_byte_start = byte_idx;
                chunk_utf16_base += chunk_utf16_len;
                chunk_utf16_len = 0;
                last_nl_byte_end = None;
                last_nl_utf16_len = 0;
            }
        }

        chunk_utf16_len += ch_u16;
        if ch == '\n' {
            last_nl_byte_end = Some(byte_idx + ch.len_utf8());
            last_nl_utf16_len = chunk_utf16_len;
        }
    }

    if chunk_byte_start < text.len() {
        ranges.push((chunk_byte_start, text.len(), chunk_utf16_base));
    }

    ranges
}

/// Validates and normalizes a word for the custom dictionary or ignore list.
pub fn normalize_dictionary_word(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().count() > 128 {
        return None;
    }
    if trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return None;
    }
    Some(trimmed.to_string())
}

/// Checks whether `word` matches any entry in `list` using Unicode case-insensitive comparison.
pub fn matches_word_list(word: &str, list: &[String]) -> bool {
    if word.is_empty() || list.is_empty() {
        return false;
    }
    let target = word.to_lowercase();
    list.iter().any(|entry| entry.to_lowercase() == target)
}

/// Merges close custom-dictionary matches (Levenshtein distance 1..=2) with
/// engine-provided suggestions, deduplicating and capping to `max_count`.
pub fn merge_custom_suggestions(
    word: &str,
    base: Vec<String>,
    custom_words: &[String],
    max_count: usize,
) -> Vec<String> {
    if max_count == 0 {
        return Vec::new();
    }

    let word_lower: Vec<char> = word.to_lowercase().chars().collect();
    let max_dist = if word_lower.len() <= 3 { 1 } else { 2 };

    let mut custom_matches: Vec<(usize, String)> = Vec::new();
    for entry in custom_words {
        let entry_lower: Vec<char> = entry.to_lowercase().chars().collect();
        if entry_lower == word_lower {
            continue;
        }
        let len_diff = entry_lower.len().abs_diff(word_lower.len());
        if len_diff > max_dist {
            continue;
        }
        let dist = levenshtein(&word_lower, &entry_lower);
        if dist >= 1 && dist <= max_dist {
            custom_matches.push((dist, entry.clone()));
        }
    }

    custom_matches.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.to_lowercase().cmp(&b.1.to_lowercase())));

    let mut out = Vec::with_capacity(max_count);
    let mut push_unique = |candidate: String| {
        if out.len() >= max_count {
            return;
        }
        if !out.iter().any(|existing: &String| existing == &candidate) {
            out.push(candidate);
        }
    };

    // Prioritize distance-1 custom words, then base engine suggestions, then distance-2 custom words.
    for (dist, w) in &custom_matches {
        if *dist == 1 {
            push_unique(w.clone());
        }
    }
    for s in base {
        push_unique(s);
    }
    for (dist, w) in custom_matches {
        if dist > 1 {
            push_unique(w);
        }
    }

    out
}

fn levenshtein(a: &[char], b: &[char]) -> usize {
    if a.is_empty() {
        return b.len();
    }
    if b.is_empty() {
        return a.len();
    }
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    let mut curr = vec![0usize; b.len() + 1];

    for (i, &ca) in a.iter().enumerate() {
        curr[0] = i + 1;
        for (j, &cb) in b.iter().enumerate() {
            let cost = usize::from(ca != cb);
            curr[j + 1] = min(min(prev[j + 1] + 1, curr[j] + 1), prev[j] + cost);
        }
        std::mem::swap(&mut prev, &mut curr);
    }
    prev[b.len()]
}

fn mark_range(mask: &mut [bool], start: usize, end: usize) {
    let clamped_end = min(end, mask.len());
    for slot in &mut mask[min(start, clamped_end)..clamped_end] {
        *slot = true;
    }
}

fn trim_trailing_cr(chars: &[(usize, char)], start: usize, end: usize) -> usize {
    if end > start && chars[end - 1].1 == '\r' {
        end - 1
    } else {
        end
    }
}

fn is_blank_line(chars: &[(usize, char)], start: usize, end: usize) -> bool {
    chars[start..end]
        .iter()
        .all(|&(_, c)| c == ' ' || c == '\t')
}

fn is_frontmatter_open(chars: &[(usize, char)], line: (usize, usize)) -> bool {
    let end = trim_trailing_cr(chars, line.0, line.1);
    let len = end.saturating_sub(line.0);
    if len < 3 {
        return false;
    }
    if chars[line.0].1 != '-' || chars[line.0 + 1].1 != '-' || chars[line.0 + 2].1 != '-' {
        return false;
    }
    chars[line.0 + 3..end]
        .iter()
        .all(|&(_, c)| c == ' ' || c == '\t')
}

fn is_frontmatter_close(chars: &[(usize, char)], line: (usize, usize)) -> bool {
    let end = trim_trailing_cr(chars, line.0, line.1);
    let len = end.saturating_sub(line.0);
    if len < 3 {
        return false;
    }
    let ch = chars[line.0].1;
    if ch != '-' && ch != '.' {
        return false;
    }
    if chars[line.0 + 1].1 != ch || chars[line.0 + 2].1 != ch {
        return false;
    }
    chars[line.0 + 3..end]
        .iter()
        .all(|&(_, c)| c == ' ' || c == '\t')
}

fn parse_opening_fence(chars: &[(usize, char)], start: usize, end: usize) -> Option<(char, usize)> {
    let mut i = start;
    let mut spaces = 0;
    while i < end && chars[i].1 == ' ' && spaces < 3 {
        i += 1;
        spaces += 1;
    }
    if i >= end {
        return None;
    }
    let fence_char = chars[i].1;
    if fence_char != '`' && fence_char != '~' {
        return None;
    }
    let mut run = 0;
    while i + run < end && chars[i + run].1 == fence_char {
        run += 1;
    }
    if run < 3 {
        return None;
    }
    if fence_char == '`' && chars[i + run..end].iter().any(|&(_, c)| c == '`') {
        return None;
    }
    Some((fence_char, run))
}

fn is_closing_fence(
    chars: &[(usize, char)],
    start: usize,
    end: usize,
    fence_char: char,
    open_len: usize,
) -> bool {
    let mut i = start;
    let mut spaces = 0;
    while i < end && chars[i].1 == ' ' && spaces < 3 {
        i += 1;
        spaces += 1;
    }
    if i >= end || chars[i].1 != fence_char {
        return false;
    }
    let mut run = 0;
    while i + run < end && chars[i + run].1 == fence_char {
        run += 1;
    }
    if run < open_len {
        return false;
    }
    chars[i + run..end]
        .iter()
        .all(|&(_, c)| c == ' ' || c == '\t')
}

fn is_indented_code_line(chars: &[(usize, char)], start: usize, end: usize) -> bool {
    let mut i = start;
    let mut cols = 0;
    while i < end {
        match chars[i].1 {
            ' ' => {
                cols += 1;
                i += 1;
            }
            '\t' => {
                cols += 4;
                i += 1;
            }
            _ => break,
        }
    }
    if cols < 4 || i >= end {
        return false;
    }

    // Do not mask indented Markdown list items.
    let first = chars[i].1;
    if matches!(first, '-' | '*' | '+')
        && i + 1 < end
        && matches!(chars[i + 1].1, ' ' | '\t')
    {
        return false;
    }
    if first.is_ascii_digit() {
        let mut j = i;
        while j < end && chars[j].1.is_ascii_digit() {
            j += 1;
        }
        if j + 1 < end
            && matches!(chars[j].1, '.' | ')')
            && matches!(chars[j + 1].1, ' ' | '\t')
        {
            return false;
        }
    }
    true
}

fn is_reference_link_definition(chars: &[(usize, char)], start: usize, end: usize) -> bool {
    let mut i = start;
    let mut spaces = 0;
    while i < end && chars[i].1 == ' ' && spaces < 3 {
        i += 1;
        spaces += 1;
    }
    if i >= end || chars[i].1 != '[' {
        return false;
    }
    let mut j = i + 1;
    while j < end && chars[j].1 != ']' && chars[j].1 != '[' {
        j += 1;
    }
    if j == i + 1 || j + 1 >= end || chars[j].1 != ']' || chars[j + 1].1 != ':' {
        return false;
    }
    j + 2 < end && matches!(chars[j + 2].1, ' ' | '\t')
}

fn count_repeated(chars: &[(usize, char)], start: usize, target: char) -> usize {
    let mut count = 0;
    while start + count < chars.len() && chars[start + count].1 == target {
        count += 1;
    }
    count
}

fn is_escaped(chars: &[(usize, char)], index: usize) -> bool {
    let mut backslashes = 0usize;
    let mut i = index;
    while i > 0 && chars[i - 1].1 == '\\' {
        backslashes += 1;
        i -= 1;
    }
    backslashes % 2 == 1
}

fn starts_with_str(chars: &[(usize, char)], start: usize, needle: &str) -> bool {
    let mut i = start;
    for nc in needle.chars() {
        if i >= chars.len() || chars[i].1 != nc {
            return false;
        }
        i += 1;
    }
    true
}

fn starts_with_ascii_ci(chars: &[(usize, char)], start: usize, needle: &str) -> bool {
    let mut i = start;
    for nc in needle.chars() {
        if i >= chars.len() || !chars[i].1.eq_ignore_ascii_case(&nc) {
            return false;
        }
        i += 1;
    }
    true
}

fn find_str(chars: &[(usize, char)], start: usize, needle: &str) -> Option<usize> {
    let mut i = start;
    while i < chars.len() {
        if starts_with_str(chars, i, needle) {
            return Some(i);
        }
        i += 1;
    }
    None
}

fn find_str_ascii_ci(chars: &[(usize, char)], start: usize, needle: &str) -> Option<usize> {
    let mut i = start;
    while i < chars.len() {
        if starts_with_ascii_ci(chars, i, needle) {
            return Some(i);
        }
        i += 1;
    }
    None
}

fn match_raw_html_block(chars: &[(usize, char)], start: usize) -> Option<usize> {
    for tag in ["script", "style", "pre", "code"] {
        if chars.get(start)?.1 != '<' {
            return None;
        }
        let name_start = start + 1;
        if !starts_with_ascii_ci(chars, name_start, tag) {
            continue;
        }
        let after_name = name_start + tag.len();
        let next = chars.get(after_name)?.1;
        if !next.is_whitespace() && next != '>' && next != '/' {
            continue;
        }
        // Locate closing '>' of opening tag (self-closing tags end right there).
        let mut gt = after_name;
        while gt < chars.len() && chars[gt].1 != '>' {
            gt += 1;
        }
        if gt >= chars.len() {
            return None;
        }
        if gt > after_name && chars[gt - 1].1 == '/' {
            return Some(gt + 1);
        }
        let close_needle = format!("</{tag}");
        if let Some(close_pos) = find_str_ascii_ci(chars, gt + 1, &close_needle) {
            let mut close_gt = close_pos + close_needle.len();
            while close_gt < chars.len() && chars[close_gt].1.is_whitespace() {
                close_gt += 1;
            }
            if close_gt < chars.len() && chars[close_gt].1 == '>' {
                return Some(close_gt + 1);
            }
        }
        // Unclosed raw block masks to end of document? Better to mask just the opening tag.
        return Some(gt + 1);
    }
    None
}

fn match_autolink(chars: &[(usize, char)], start: usize) -> Option<usize> {
    if chars.get(start)?.1 != '<' {
        return None;
    }
    let inner_start = start + 1;
    let is_scheme = starts_with_ascii_ci(chars, inner_start, "https://")
        || starts_with_ascii_ci(chars, inner_start, "http://")
        || starts_with_ascii_ci(chars, inner_start, "mailto:")
        || starts_with_ascii_ci(chars, inner_start, "mdimg://");

    let mut j = inner_start;
    let mut saw_at = false;
    let mut saw_dot_after_at = false;
    while j < chars.len() {
        let c = chars[j].1;
        if c == '>' {
            if j > inner_start && (is_scheme || (saw_at && saw_dot_after_at)) {
                return Some(j + 1);
            }
            return None;
        }
        if c.is_whitespace() || c == '<' {
            return None;
        }
        if c == '@' {
            saw_at = true;
        } else if saw_at && c == '.' {
            saw_dot_after_at = true;
        }
        j += 1;
    }
    None
}

fn match_html_tag(chars: &[(usize, char)], start: usize) -> Option<usize> {
    if chars.get(start)?.1 != '<' {
        return None;
    }
    let mut i = start + 1;
    if i >= chars.len() {
        return None;
    }
    let closing = chars[i].1 == '/';
    if closing {
        i += 1;
    }
    if i >= chars.len() || !chars[i].1.is_ascii_alphabetic() {
        return None;
    }
    i += 1;
    while i < chars.len() && (chars[i].1.is_ascii_alphanumeric() || chars[i].1 == '-') {
        i += 1;
    }
    if i >= chars.len() {
        return None;
    }
    let next = chars[i].1;
    if closing {
        while i < chars.len() && chars[i].1.is_whitespace() && chars[i].1 != '\n' {
            i += 1;
        }
        return if i < chars.len() && chars[i].1 == '>' {
            Some(i + 1)
        } else {
            None
        };
    }
    if next != '>' && next != '/' && !next.is_whitespace() {
        return None;
    }
    let mut in_quote: Option<char> = None;
    while i < chars.len() {
        let c = chars[i].1;
        if let Some(q) = in_quote {
            if c == q {
                in_quote = None;
            }
            i += 1;
            continue;
        }
        if c == '"' || c == '\'' {
            in_quote = Some(c);
            i += 1;
            continue;
        }
        if c == '<' || c == '\n' {
            return None;
        }
        if c == '>' {
            return Some(i + 1);
        }
        i += 1;
    }
    None
}

fn find_matching_backticks(
    chars: &[(usize, char)],
    mask: &[bool],
    start: usize,
    run_len: usize,
) -> Option<usize> {
    let mut i = start;
    let mut saw_newline = false;
    while i < chars.len() {
        if mask[i] {
            return None;
        }
        let c = chars[i].1;
        if c == '\n' {
            if saw_newline {
                return None;
            }
            saw_newline = true;
            i += 1;
            continue;
        }
        if c != ' ' && c != '\t' && c != '\r' {
            saw_newline = false;
        }
        if c == '`' {
            let run = count_repeated(chars, i, '`');
            if run == run_len {
                return Some(i);
            }
            i += run;
            continue;
        }
        i += 1;
    }
    None
}

fn find_closing_double_dollar(chars: &[(usize, char)], mask: &[bool], start: usize) -> Option<usize> {
    let mut i = start;
    while i + 1 < chars.len() {
        if mask[i] {
            return None;
        }
        if chars[i].1 == '$' && chars[i + 1].1 == '$' && !is_escaped(chars, i) {
            return Some(i);
        }
        i += 1;
    }
    None
}

fn match_inline_latex(chars: &[(usize, char)], mask: &[bool], open: usize) -> Option<usize> {
    if open + 1 >= chars.len() || chars[open + 1].1.is_whitespace() || chars[open + 1].1 == '$' {
        return None;
    }

    let content_start = open + 1;
    let mut i = content_start;
    let mut has_whitespace = false;
    let mut has_math_op = false;

    while i < chars.len() {
        if mask[i] {
            return None;
        }
        let c = chars[i].1;
        if c == '\n' {
            return None;
        }
        if c == '$' && !is_escaped(chars, i) {
            if i == content_start || chars[i - 1].1.is_whitespace() {
                return None;
            }
            // Reject closing `$` followed immediately by a digit (currency).
            if i + 1 < chars.len() && chars[i + 1].1.is_ascii_digit() {
                return None;
            }
            // Reject currency like "$5 and $10".
            if chars[content_start].1.is_ascii_digit() && has_whitespace && !has_math_op {
                return None;
            }
            return Some(i + 1);
        }
        if c.is_whitespace() {
            has_whitespace = true;
        } else if matches!(c, '\\' | '^' | '_' | '=' | '+' | '*' | '/' | '{' | '}') {
            has_math_op = true;
        }
        i += 1;
    }
    None
}

fn match_footnote(chars: &[(usize, char)], start: usize) -> Option<usize> {
    let mut i = start + 2;
    if i >= chars.len() {
        return None;
    }
    while i < chars.len() && chars[i].1 != ']' && !chars[i].1.is_whitespace() && chars[i].1 != '\n' {
        i += 1;
    }
    if i == start + 2 || i >= chars.len() || chars[i].1 != ']' {
        return None;
    }
    let end = if i + 1 < chars.len() && chars[i + 1].1 == ':' {
        i + 2
    } else {
        i + 1
    };
    Some(end)
}

fn match_paren_destination(chars: &[(usize, char)], open: usize) -> Option<usize> {
    if chars.get(open)?.1 != '(' {
        return None;
    }
    let mut i = open + 1;
    let mut depth = 1usize;
    let mut in_angle = false;
    let mut in_quote: Option<char> = None;

    while i < chars.len() {
        let c = chars[i].1;
        if c == '\n' {
            return None;
        }
        if c == '\\' && i + 1 < chars.len() {
            i += 2;
            continue;
        }
        if let Some(q) = in_quote {
            if c == q {
                in_quote = None;
            }
            i += 1;
            continue;
        }
        if in_angle {
            if c == '>' {
                in_angle = false;
            }
            i += 1;
            continue;
        }
        match c {
            '<' if i == open + 1 => in_angle = true,
            '"' | '\'' => in_quote = Some(c),
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    return Some(i + 1);
                }
            }
            _ => {}
        }
        i += 1;
    }
    None
}

fn match_ref_id_bracket(chars: &[(usize, char)], open: usize) -> Option<usize> {
    if chars.get(open)?.1 != '[' {
        return None;
    }
    let mut i = open + 1;
    while i < chars.len() {
        let c = chars[i].1;
        if c == '\n' || c == '[' {
            return None;
        }
        if c == ']' {
            return Some(i + 1);
        }
        i += 1;
    }
    None
}

fn match_bare_url(chars: &[(usize, char)], start: usize) -> Option<usize> {
    let is_boundary = start == 0
        || !chars[start - 1].1.is_alphanumeric();
    if !is_boundary {
        return None;
    }

    let prefixes = ["https://", "http://", "mailto:", "mdimg://", "www."];
    let matched = prefixes
        .iter()
        .find(|&&p| starts_with_ascii_ci(chars, start, p))?;

    let mut i = start + matched.len();
    if i >= chars.len() || chars[i].1.is_whitespace() {
        return None;
    }

    let mut paren_depth = 0usize;
    while i < chars.len() {
        let c = chars[i].1;
        if c.is_whitespace() || matches!(c, ']' | '>' | '"' | '\'') {
            break;
        }
        if c == '(' {
            paren_depth += 1;
        } else if c == ')' {
            if paren_depth == 0 {
                break;
            }
            paren_depth -= 1;
        }
        i += 1;
    }

    while i > start + matched.len()
        && matches!(chars[i - 1].1, '.' | ',' | ';' | ':' | '!' | '?')
    {
        i -= 1;
    }

    Some(i)
}

fn match_email(chars: &[(usize, char)], mask: &[bool], start: usize) -> Option<usize> {
    let is_local = |c: char| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '%' | '+' | '-');
    let is_domain = |c: char| c.is_ascii_alphanumeric() || matches!(c, '.' | '-');

    if start > 0 && !mask[start - 1] && is_local(chars[start - 1].1) {
        return None;
    }
    if !is_local(chars.get(start)?.1) {
        return None;
    }

    let mut i = start;
    while i < chars.len() && !mask[i] && is_local(chars[i].1) {
        i += 1;
    }
    if i == start || i >= chars.len() || chars[i].1 != '@' {
        return None;
    }
    let domain_start = i + 1;
    i = domain_start;
    let mut last_dot: Option<usize> = None;
    while i < chars.len() && !mask[i] && is_domain(chars[i].1) {
        if chars[i].1 == '.' {
            last_dot = Some(i);
        }
        i += 1;
    }
    // Trim trailing dots.
    while i > domain_start && chars[i - 1].1 == '.' {
        i -= 1;
    }
    let dot = last_dot?;
    if dot <= domain_start || dot + 2 >= i {
        return None;
    }
    let tld_len = i - (dot + 1);
    if tld_len < 2 || !chars[dot + 1..i].iter().all(|&(_, c)| c.is_ascii_alphabetic()) {
        return None;
    }
    Some(i)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_utf16_invariant(original: &str, masked: &str) {
        assert_eq!(
            original.encode_utf16().count(),
            masked.encode_utf16().count(),
            "UTF-16 length mismatch:\norig:   {original:?}\nmasked: {masked:?}"
        );
        let orig_u16: Vec<u16> = original.encode_utf16().collect();
        let mask_u16: Vec<u16> = masked.encode_utf16().collect();
        for (idx, (&o, &m)) in orig_u16.iter().zip(mask_u16.iter()).enumerate() {
            if o == b'\n' as u16 || o == b'\r' as u16 {
                assert_eq!(o, m, "line ending shifted at UTF-16 index {idx}");
            }
        }
    }

    #[test]
    fn preserves_utf16_offsets_with_emoji_and_unicode() {
        let doc = "Hello 🚀 `bad_code` café — [chekc](https://exmple.com/🚀) end.\r\nSecond line\n";
        let masked = mask_markdown_for_spellcheck(doc, true);
        assert_utf16_invariant(doc, &masked);
        assert!(masked.contains("Hello 🚀"));
        assert!(!masked.contains("bad_code"));
        assert!(masked.contains("café"));
        assert!(masked.contains("[chekc]"));
        assert!(!masked.contains("exmple.com"));
        assert!(masked.contains("Second line"));
    }

    #[test]
    fn returns_unmasked_when_disabled() {
        let doc = "```rust\nlet teh = 1;\n```\n`myVar` https://exmple.com";
        assert_eq!(mask_markdown_for_spellcheck(doc, false), doc);
    }

    #[test]
    fn masks_frontmatter_fences_indented_code_and_preserves_lists() {
        let doc = "\
---
title: teh frontmatter
author: tkrios
---
Prose line with speling.

```rust
let badident = 1;
```

~~~
tilde_code_block
~~~

    indented_code_word
    another_code_word

- list item
    - nested list speling
    1. numbered list word
";
        let masked = mask_markdown_for_spellcheck(doc, true);
        assert_utf16_invariant(doc, &masked);
        assert!(!masked.contains("frontmatter"));
        assert!(masked.contains("Prose line with speling."));
        assert!(!masked.contains("badident"));
        assert!(!masked.contains("tilde_code_block"));
        assert!(!masked.contains("indented_code_word"));
        assert!(!masked.contains("another_code_word"));
        assert!(masked.contains("list item"));
        assert!(masked.contains("nested list speling"));
        assert!(masked.contains("numbered list word"));
    }

    #[test]
    fn masks_inline_code_double_backticks_and_latex_but_not_currency() {
        let doc = "Use ``foo `bar` baz`` and `myVar`. Math: $x_i + y_j$ and $$\\alpha + \\beta$$. Price is $5 and $10 today.";
        let masked = mask_markdown_for_spellcheck(doc, true);
        assert_utf16_invariant(doc, &masked);
        assert!(!masked.contains("foo `bar` baz"));
        assert!(!masked.contains("myVar"));
        assert!(!masked.contains("x_i"));
        assert!(!masked.contains("\\alpha"));
        assert!(masked.contains("$5 and $10 today."));
    }

    #[test]
    fn masks_html_comments_raw_blocks_and_tags() {
        let doc = "Start <!-- hiden coment --> mid <span class=\"foo\">visble</span> <pre>rawcode</pre> <CODE>morecode</CODE> end.";
        let masked = mask_markdown_for_spellcheck(doc, true);
        assert_utf16_invariant(doc, &masked);
        assert!(!masked.contains("hiden"));
        assert!(!masked.contains("class=\"foo\""));
        assert!(masked.contains("visble"));
        assert!(!masked.contains("rawcode"));
        assert!(!masked.contains("morecode"));
        assert!(masked.contains("Start"));
        assert!(masked.contains("end."));
    }

    #[test]
    fn masks_links_urls_emails_and_reference_defs_while_checking_link_text() {
        let doc = "\
Read [check ths](https://en.wikipedia.org/wiki/Rust_(programming_language)) and [ref link][bad-ref-id].
Email me@exmple.org or visit https://exmple.com/badslug, or <https://other.example/x>.
![alt txet](images/my_pic.png)

[bad-ref-id]: https://exmple.com/ref
";
        let masked = mask_markdown_for_spellcheck(doc, true);
        assert_utf16_invariant(doc, &masked);
        assert!(masked.contains("[check ths]"));
        assert!(!masked.contains("wikipedia.org"));
        assert!(!masked.contains("programming_language"));
        assert!(masked.contains("[ref link]"));
        assert!(!masked.contains("bad-ref-id"));
        assert!(!masked.contains("me@exmple.org"));
        assert!(!masked.contains("exmple.com/badslug"));
        assert!(!masked.contains("other.example"));
        assert!(masked.contains("[alt txet]"));
        assert!(!masked.contains("my_pic.png"));
    }

    #[test]
    fn masks_flanking_underscores_but_keeps_snake_case() {
        let doc = "Try _emph_ and __strong__ plus snake_case_ident.";
        let masked = mask_markdown_for_spellcheck(doc, true);
        assert_utf16_invariant(doc, &masked);
        assert!(masked.contains(" emph "));
        assert!(masked.contains(" strong "));
        assert!(masked.contains("snake_case_ident"));
    }

    #[test]
    fn trims_markdown_edge_delimiters_with_utf16_offsets() {
        let doc = "🚀 **teh** __recieve__";
        // "🚀 " is 3 UTF-16 units; "**teh**" starts at 3, length 7
        let (s, l, w) = trim_markdown_edge_delimiters(doc, 3, 7).expect("trimmed");
        assert_eq!((s, l, w.as_str()), (5, 3, "teh"));

        let (s2, l2, w2) = trim_markdown_edge_delimiters(doc, 11, 11).expect("trimmed");
        assert_eq!((s2, l2, w2.as_str()), (13, 7, "recieve"));
    }

    #[test]
    fn chunks_on_newlines_with_exact_utf16_bases() {
        let doc = "alpha\nbeta\ngamma\ndelta";
        let chunks = chunk_utf16_ranges(doc, 16);
        assert!(chunks.len() >= 2);
        let mut reconstructed = String::new();
        let mut expected_base = 0;
        for (bs, be, base) in chunks {
            assert_eq!(base, expected_base);
            let slice = &doc[bs..be];
            reconstructed.push_str(slice);
            expected_base += slice.encode_utf16().count();
        }
        assert_eq!(reconstructed, doc);
    }

    #[test]
    fn validates_matches_and_merges_custom_dictionary_words() {
        assert_eq!(
            normalize_dictionary_word("  Comrak  "),
            Some("Comrak".to_string())
        );
        assert_eq!(normalize_dictionary_word(""), None);
        assert_eq!(normalize_dictionary_word("two words"), None);
        assert_eq!(normalize_dictionary_word("bad\nword"), None);

        let custom = vec!["Comrak".to_string(), "Tauri".to_string(), "WebView".to_string()];
        assert!(matches_word_list("comrak", &custom));
        assert!(matches_word_list("COMRAK", &custom));
        assert!(!matches_word_list("comrakx", &custom));

        let merged = merge_custom_suggestions(
            "comrk",
            vec!["cork".to_string(), "corn".to_string()],
            &custom,
            4,
        );
        assert_eq!(merged[0], "Comrak");
        assert!(merged.contains(&"cork".to_string()));
        assert_eq!(merged.len(), 3);
    }
}
