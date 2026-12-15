# 世界上的某個小孩，今天怎麼過？（One-Day-Kids）

8–12 歲全球兒童生活互動文字繪本（純靜態前端、零後端、零兒少個資蒐集）。  
An interactive, data-driven text storybook letting 8–12 year-olds experience a day in the life of a peer drawn from real global child demographics (UN WPP, World Bank, UNESCO, ILOSTAT, UNICEF).

## 🌐 Live Demo (GitHub Pages)

- **v2 (Latest)**: https://eponie.github.io/one-day-kids/
- **v1 (Archived)**: https://eponie.github.io/one-day-kids/v1/

## 🚀 Local Run

```bash
node scripts/serve.mjs
# Open http://127.0.0.1:8765/ (or /v1/)
```

## 🧪 CI & Verification Gates

```bash
node --check app/app.mjs v1/app.mjs scripts/serve.mjs
node scripts/audit_events.mjs
node scripts/audit_coverage.mjs
node scripts/audit_transcripts.mjs --n=1000
node --test tests/engine/characterEngine.test.mjs
```
