# React + Vite

## Launcher release assets

The public launch page is at `/launcher`. Each platform initially offers a “Download demo” ZIP containing a sample release note. Set `VITE_LAUNCHER_WINDOWS_URL` or `VITE_LAUNCHER_LINUX_URL` to the official installer URL for that platform and rebuild the frontend to switch its button to “Download”.

Add the desktop and controller screenshots as `src/assets/launcher/pc.webp` and `src/assets/launcher/console.webp`. The mode selector displays each image as soon as it is included in the build.

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Babel](https://babeljs.io/) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
