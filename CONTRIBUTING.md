# Contributing to Gemini-Task-Auto

Contributions that keep the extension fast, lightweight, zero-dependency at runtime, and strictly verified are welcome.

## Development Setup

```bash
git clone https://github.com/VoxDroid/Gemini-Task-Auto.git
cd Gemini-Task-Auto
npm install
npm run verify
```

## Standards

1. **Strict TypeScript**: Code must pass `tsc --noEmit` with zero errors and no `any`.
2. **100% Coverage Gate**: All changes under `src/` must maintain **100% statements, branches, functions, and lines** in `vitest.config.ts`.
3. **Zero External Runtime Dependencies**: Keep `dist/` lean and self-contained; all assets are bundled locally.
4. **Least-Privilege Manifest**: Avoid adding new permissions or host origins unless strictly required.
5. **Icon Changes**: Regenerate flat 2D icons via `npm run build:icons` (headless Blender 5.1) instead of manually editing output PNGs.
