# pelo-lite

**iTutor — a liquid-glass tutoring app.** 🎓✨

A single-page tutoring web app with Apple-style *Liquid Glass* UI: frosted glass panels with refraction edge highlights, a light-following glare on hover, an animated aurora backdrop and full light/dark themes.

## Features

- 🧊 **Liquid glass interface** — `backdrop-filter` frosted panels, specular gradient borders, top sheen, grain overlay and pointer-tracked glare on every card
- 🤖 **AI Tutor chat** — instant answers from a built-in knowledge base (math, science, study skills) plus a safe expression evaluator for arithmetic (`Solve 12 * (3 + 4)`)
- ⏱️ **Pomodoro focus timer** — animated SVG progress ring, focus/break modes, and the tutor cheerleading you when a session ends
- 📚 **Subjects & progress** — Mathematics, Physics, Chemistry, Biology, English, Coding with progress bars
- 👩‍🏫 **Mentor cards** — bookable 1-on-1 tutors
- 🌗 **Dark / light themes** — persisted in `localStorage`
- 📱 **Responsive** — desktop, tablet and mobile layouts, plus reduced-motion support

## Run it

Everything is a self-contained static page (no build step, no dependencies):

```bash
# either just open the file
open index.html

# or serve it locally
python3 -m http.server 8000
# → http://localhost:8000
```

## Files

| File | Description |
| --- | --- |
| `index.html` | **iTutor** — liquid glass tutoring app (this repo's homepage) |
| `sweetie.html` | 🎀 Sweetie — the original voice-assistant demo |

## Deploy

Push this repo to [Vercel](https://vercel.com) (or GitHub Pages) as a static site — no configuration required.
