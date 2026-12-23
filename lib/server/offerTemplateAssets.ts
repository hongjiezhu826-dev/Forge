// Privately supplied Word templates are omitted from the public source.
type OfferTemplateAsset = { sha256: string; base64: string };
export const offerTemplateAssets: Partial<Record<"social" | "campus", OfferTemplateAsset>> = {};
export const previousSocialOfferTemplate: OfferTemplateAsset | undefined = undefined;
