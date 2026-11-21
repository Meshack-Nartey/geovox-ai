import path from "node:path";

/** All runtime data lives in backend/data (git-ignored): the SQLite database, API cache. */
export const DATA_DIR = process.env.GEOVOX_DATA_DIR || path.resolve(__dirname, "../../data");
