# "The Loop Acts Like a Wave": content audit

2026-12-10. Read-only content audit of the live essay, read from `mindbendingpixels-www` `origin/main` at `4fc63a0` (a clean export). Line numbers are lines of that HTML file; each finding quotes enough text to find it in the source.

Asked by Andy: "lets do a content audit of our blog and essays, look for consistency and clarity oppportunites, feel free to roadmaip opportunities", then "add problems to roadmaip for fixes across the board". The Scrutinizer half of the audit is `scrutinizer-repo/scrutinizer2025/docs/assessments/2026-12-10-blog-content-audit.md`.

File: `mindbendingpixels-www/fly-casting/essay/index.html`, byte-identical to `essay/index.html` on `origin/main` (`d7b21c5`).

This audit is about consistency and clarity. Whether the essay's claims match what the model does is the existing item `essay-revision` and its audit at `notes/docs-audit-2026-12-04.md`; nothing here repeats it.

## Verdict

The most disciplined of the three about limits: each section says what is measured, what is guessed and what is wrong, and there is no earlier-version narrative at all. The numbers I could cross-check inside the essay agree (straightness 94/91/88/76 %, the 18 % bend share against 82 %, release timing 0.10 s against rod-straight at 0.037 s). The problems are in the scaffolding.

## Findings, by value

| # | Finding | Where | Fix |
|---|---|---|---|
| 1 | **Reader text names scripts and files.** "scripts/loop-tension.mjs reads the tension in the four segments"; "The numbers here come from scripts/figures.mjs… and from lever.json. node scripts/check-numbers.mjs checks every number"; "the keyframed cast-0-scripted". Andy had this kind of reference removed from the Spinodal essay ("get rid of that git silliness"). | `:325`, `:470`, `:461` | Say what is done ("every number here is checked by a script in the repository") and link the technical reference. |
| 2 | **Three sources are listed and never cited.** Ekander, Perkins & Richards (2025), Gatti-Bono & Perkins (2002) and Mosser & Buchman (1980) appear only in the Sources list; the FFI paper appears only as the container for two reprints. | `:490`, `:492`, `:499`, `:495` | Cite each where it supports a statement, or move them under "Further reading". |
| 3 | **One comparison rests on notes.** The 1.3 s between strokes is "read from its graphs… taken from our notes on the paper" (Anderson, Perkins & Richards). The essay's second paragraph of "The cast" uses it as the check on the model's 1.30 s. | `:240`, `:487` | Re-read the figure and cite its number, or soften the sentence to "about". The source note is honest; the body is firmer than the note. |
| 4 | "All four lie inside the range of the four casts", but the prose gives filmed ranges for three of the four events. The half-peak time (0.060 s) has none. | `:346`-`:348` | Give the fourth range, or say three. The table at `:358` may carry it; the sentence should stand without the table. |
| 5 | Figure 2d comes before Figure 2c. | `:327`, `:329` | Renumber. |
| 6 | Undefined terms: "node" ("the nodes are 15 cm apart"), "tip-top", "XPBD", "capstan rule". "RSP", "MAV", "MCL", "MCF" and "ILS" are defined. | `:329`, `:427`, `:390` | A clause each at first use. |
| 7 | "At the bottom of the 22 to 26 m/s" that Løvoll and Borger filmed is said in "The cast" and again in section 3. | `:240`, `:348` | Keep it in section 3. |
| 8 | "What it needs next is high-speed video of real casts" may be out of date if the 240 fps reference footage has arrived. | `:462` | Check and update. Not verified. |
| 9 | Studio credit is a text line. | `:511` | The one-line mark. |

## The three essays side by side

| | Spinodal, "Teaching Wax to Unmix" | Protoplasm, "Pressed Between Glass" | Fly casting, "The Loop Acts Like a Wave" |
|---|---|---|---|
| Words (text only) | about 5,800 | about 8,600 | about 4,300 |
| Kicker | Inside the Math · Spinodal | Protoplasm · a history | Inside the Math · Fly casting |
| Byline and date | yes | none | yes |
| Physics-or-design tags | Physics / Design / Rendering | Kept / Bent / Made up | Physics / Design |
| Citations | author-year links, APA list | numbered notes, 48 | author-year links, APA list |
| File or script names in reader text | shader names in code blocks only | "In the code: opticsProject.wgsl" (4 places) | script paths, a JSON file and a `node` command in prose |
| Earlier-version sentences | 4 | 4, plus dated test logs | none |
| Studio credit | "From Mind Bending Pixels, after…" | "…by Mind Bending Pixels" | "A casting model from Mind Bending Pixels" |
| Spelling | colour | colour | colour |

None of the three footers uses the one-line `a.mbp-credit` mark that is the rule for studio credit since 2026-12-03. The memory note says essays had not been converted; this confirms they still are not on `origin/main`.

## Not checked

- No source was checked against the paper or page it cites.
- Figures, demos and video were not opened; captions were not compared with what they show, and no contrast was measured.
- Numbers were checked only against other numbers in the same essay, not against the model or its figure data.
- External links were not tested.
- `fly-casting/reference/` (about 20,700 words), `casts/`, `faults/`, `controls/` and `changelog/` were not read.
