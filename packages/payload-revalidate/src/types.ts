export type PathTarget = string | { path: string; type?: "layout" | "page" };

export type WirePath = { path: string; type?: "layout" | "page" };

export type Targets = { tags?: string[]; paths?: PathTarget[] };

export type WireBatch = { tags: string[]; paths: WirePath[] };
