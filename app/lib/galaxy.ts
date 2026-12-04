// A Galaxy phone, by model id ("gs25u", "gzfold7") or name ("Galaxy S25 Ultra").
// Not a Galaxy Tab, Watch, Buds or Book.
const GALAXY_PHONE = /^g(?:s\d|z(?:flip|fold|trifold)|note\d)|\bgalaxy (?:s ?\d|z |note|a ?\d|(?:flip|fold|trifold)(?![a-z]))/i;
export const isGalaxyPhone = (model: unknown): boolean => typeof model === "string" && GALAXY_PHONE.test(model.trim());
