export const SAMPLE_FILE_NAME = "Welcome.md";

export const SAMPLE_MARKDOWN = `# Welcome to Markdown Reader

A fast, focused **Windows 11** desktop reader built with **Rust** and **Tauri v2**, styled with Windows 11 **Fluent Design** and native **Mica** translucency.

> [!NOTE]
> Markdown parsing and HTML sanitization run natively in Rust using \`comrak\` and \`ammonia\`, keeping local reading fast and XSS-safe.

> [!TIP]
> Press <kbd>Ctrl</kbd> + <kbd>O</kbd> to open any Markdown file, or drag and drop a \`.md\` file directly onto this window.

---

## GitHub Flavored Markdown

### Feature Matrix

| Capability | Engine | Runs Offline |
| :--- | :--- | :---: |
| CommonMark + GFM Tables & Tasks | Rust (\`comrak\`) | Yes |
| GitHub Alerts & Callouts | Rust (\`comrak\`) | Yes |
| HTML XSS Sanitization | Rust (\`ammonia\`) | Yes |
| Syntax Highlighting | \`highlight.js\` | Yes |
| LaTeX Math Equations | \`KaTeX\` | Yes |
| Diagrams & Flowcharts | \`Mermaid\` | Yes |

### Reading Checklist

- [x] Native Windows 11 Mica translucency with automatic fallback
- [x] System, Light, and Dark Fluent themes
- [x] Drag-and-drop and \`.md\` file association support
- [x] Sandboxed local image loading for relative \`./images/...\` paths

---

## Callouts & Alerts

> [!IMPORTANT]
> Relative links to sibling \`.md\` files open seamlessly inside the reader, while external links launch in your default browser.

> [!WARNING]
> Local images are sandboxed strictly to the opened document's directory to prevent path traversal.

> [!CAUTION]
> Embedded \`<script>\` tags, inline event handlers, and \`javascript:\` URLs are automatically stripped before rendering.

---

## Syntax Highlighting

\`\`\`rust
use comrak::{format_html, parse_document, Arena, Options};

pub fn parse_gfm(source: &str) -> String {
    let arena = Arena::new();
    let mut options = Options::default();
    options.extension.table = true;
    options.extension.alerts = true;
    options.extension.math_dollars = true;

    let root = parse_document(&arena, source, &options);
    let mut html = String::new();
    format_html(root, &options, &mut html).unwrap();
    html
}
\`\`\`

---

## LaTeX Math (KaTeX)

Inline math flows naturally with prose, such as Euler's identity $e^{i\\pi} + 1 = 0$ or the quadratic formula $x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$.

Display equations render crisply on their own centered block:

$$
\\mathcal{F}(\\omega) = \\int_{-\\infty}^{\\infty} f(t)\\, e^{-i\\omega t}\\, dt
$$

---

## Mermaid Diagrams

\`\`\`mermaid
flowchart LR
    File[".md File on Disk"] --> Rust["Rust Backend (comrak + ammonia)"]
    Rust --> IPC["Tauri v2 IPC"]
    IPC --> View["WebView2 Fluent Surface"]
    View --> Code["highlight.js"]
    View --> Math["KaTeX"]
    View --> Chart["Mermaid SVG"]
\`\`\`

<details>
<summary>Keyboard Shortcuts &amp; Tips</summary>

- <kbd>Ctrl</kbd> + <kbd>O</kbd> — Open a Markdown file
- Drag &amp; drop any \`.md\`, \`.markdown\`, \`.mdown\`, or \`.mkd\` file anywhere on the window
- Double-click associated \`.md\` files in Windows Explorer to open or focus the existing window

</details>
`;

/**
 * Fallback pre-rendered Comrak-equivalent HTML used ONLY when previewing the
 * frontend in a standalone browser (outside the Tauri Rust runtime).
 * Inside the Tauri desktop app, SAMPLE_MARKDOWN is rendered directly by Rust.
 */
export const SAMPLE_FALLBACK_HTML = `
<h1 id="welcome-to-markdown-reader">Welcome to Markdown Reader</h1>
<p>A fast, focused <strong>Windows 11</strong> desktop reader built with <strong>Rust</strong> and <strong>Tauri v2</strong>, styled with Windows 11 <strong>Fluent Design</strong> and native <strong>Mica</strong> translucency.</p>
<div class="markdown-alert markdown-alert-note">
<p class="markdown-alert-title">Note</p>
<p>Markdown parsing and HTML sanitization run natively in Rust using <code>comrak</code> and <code>ammonia</code>, keeping local reading fast and XSS-safe.</p>
</div>
<div class="markdown-alert markdown-alert-tip">
<p class="markdown-alert-title">Tip</p>
<p>Press <kbd>Ctrl</kbd> + <kbd>O</kbd> to open any Markdown file, or drag and drop a <code>.md</code> file directly onto this window.</p>
</div>
<hr />
<h2 id="github-flavored-markdown">GitHub Flavored Markdown</h2>
<h3 id="feature-matrix">Feature Matrix</h3>
<table>
<thead>
<tr>
<th align="left">Capability</th>
<th align="left">Engine</th>
<th align="center">Runs Offline</th>
</tr>
</thead>
<tbody>
<tr>
<td align="left">CommonMark + GFM Tables &amp; Tasks</td>
<td align="left">Rust (<code>comrak</code>)</td>
<td align="center">Yes</td>
</tr>
<tr>
<td align="left">GitHub Alerts &amp; Callouts</td>
<td align="left">Rust (<code>comrak</code>)</td>
<td align="center">Yes</td>
</tr>
<tr>
<td align="left">HTML XSS Sanitization</td>
<td align="left">Rust (<code>ammonia</code>)</td>
<td align="center">Yes</td>
</tr>
<tr>
<td align="left">Syntax Highlighting</td>
<td align="left"><code>highlight.js</code></td>
<td align="center">Yes</td>
</tr>
<tr>
<td align="left">LaTeX Math Equations</td>
<td align="left"><code>KaTeX</code></td>
<td align="center">Yes</td>
</tr>
<tr>
<td align="left">Diagrams &amp; Flowcharts</td>
<td align="left"><code>Mermaid</code></td>
<td align="center">Yes</td>
</tr>
</tbody>
</table>
<h3 id="reading-checklist">Reading Checklist</h3>
<ul>
<li><input type="checkbox" checked="" disabled="" /> Native Windows 11 Mica translucency with automatic fallback</li>
<li><input type="checkbox" checked="" disabled="" /> System, Light, and Dark Fluent themes</li>
<li><input type="checkbox" checked="" disabled="" /> Drag-and-drop and <code>.md</code> file association support</li>
<li><input type="checkbox" checked="" disabled="" /> Sandboxed local image loading for relative <code>./images/...</code> paths</li>
</ul>
<hr />
<h2 id="callouts-alerts">Callouts &amp; Alerts</h2>
<div class="markdown-alert markdown-alert-important">
<p class="markdown-alert-title">Important</p>
<p>Relative links to sibling <code>.md</code> files open seamlessly inside the reader, while external links launch in your default browser.</p>
</div>
<div class="markdown-alert markdown-alert-warning">
<p class="markdown-alert-title">Warning</p>
<p>Local images are sandboxed strictly to the opened document's directory to prevent path traversal.</p>
</div>
<div class="markdown-alert markdown-alert-caution">
<p class="markdown-alert-title">Caution</p>
<p>Embedded <code>&lt;script&gt;</code> tags, inline event handlers, and <code>javascript:</code> URLs are automatically stripped before rendering.</p>
</div>
<hr />
<h2 id="syntax-highlighting">Syntax Highlighting</h2>
<pre><code class="language-rust">use comrak::{format_html, parse_document, Arena, Options};

pub fn parse_gfm(source: &amp;str) -&gt; String {
    let arena = Arena::new();
    let mut options = Options::default();
    options.extension.table = true;
    options.extension.alerts = true;
    options.extension.math_dollars = true;

    let root = parse_document(&amp;arena, source, &amp;options);
    let mut html = String::new();
    format_html(root, &amp;options, &amp;mut html).unwrap();
    html
}
</code></pre>
<hr />
<h2 id="latex-math-katex">LaTeX Math (KaTeX)</h2>
<p>Inline math flows naturally with prose, such as Euler's identity <span data-math-style="inline">e^{i\\pi} + 1 = 0</span> or the quadratic formula <span data-math-style="inline">x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}</span>.</p>
<p>Display equations render crisply on their own centered block:</p>
<p><span data-math-style="display">\\mathcal{F}(\\omega) = \\int_{-\\infty}^{\\infty} f(t)\\, e^{-i\\omega t}\\, dt</span></p>
<hr />
<h2 id="mermaid-diagrams">Mermaid Diagrams</h2>
<pre><code class="language-mermaid">flowchart LR
    File[".md File on Disk"] --&gt; Rust["Rust Backend (comrak + ammonia)"]
    Rust --&gt; IPC["Tauri v2 IPC"]
    IPC --&gt; View["WebView2 Fluent Surface"]
    View --&gt; Code["highlight.js"]
    View --&gt; Math["KaTeX"]
    View --&gt; Chart["Mermaid SVG"]
</code></pre>
<details>
<summary>Keyboard Shortcuts &amp; Tips</summary>
<ul>
<li><kbd>Ctrl</kbd> + <kbd>O</kbd> — Open a Markdown file</li>
<li>Drag &amp; drop any <code>.md</code>, <code>.markdown</code>, <code>.mdown</code>, or <code>.mkd</code> file anywhere on the window</li>
<li>Double-click associated <code>.md</code> files in Windows Explorer to open or focus the existing window</li>
</ul>
</details>
`;
