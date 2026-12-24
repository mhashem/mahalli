/** The built app, and a development server for the gallery, which the built app does not have. */
export const PORT = Number(process.env.E2E_PORT ?? 4173);
export const GALLERY_PORT = PORT + 1000;
export const GALLERY = `http://localhost:${GALLERY_PORT}/gallery`;
