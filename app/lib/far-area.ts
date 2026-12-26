// A seller saying where they are, when it is outside the Austin area. Messenger
// gives us no location, and a website visitor can be away from where their IP
// puts them. "The only thing is I'm in the Victoria Texas area" got a canned
// "welcome to top cash. what have you got to sell?" (2026-12-26); the owner
// wants these sellers sent to the website's free shipping label instead.

// Where the team meets or drives to (North Austin meetups).
const AUSTIN_AREA = /\b(?:austin|atx|round\s*rock|pflugerville|cedar\s*park|leander|georgetown|hutto|manor|del\s*valle|kyle|buda|lakeway|bee\s*cave|dripping\s*springs|taylor|liberty\s*hill|jarrell|elgin|wells\s*branch|anderson\s*mill|brushy\s*creek|lago\s*vista|jonestown|sunset\s*valley|west\s*lake|westlake)\b/;

// Places a seller names without "area" / "Texas" after them.
const FAR_PLACES = /^(?:houston|dallas|san\s+antonio|fort\s+worth|ft\.?\s+worth|el\s+paso|corpus(?:\s+christi)?|victoria|waco|killeen|temple|belton|harker\s+heights|copperas\s+cove|lampasas|lubbock|amarillo|laredo|mcallen|edinburg|mission|pharr|harlingen|brownsville|beaumont|port\s+arthur|tyler|longview|midland|odessa|abilene|san\s+angelo|wichita\s+falls|college\s+station|bryan|seguin|new\s+braunfels|lockhart|luling|gonzales|bastrop|giddings|la\s+grange|smithville|llano|burnet|marble\s+falls|brenham|navasota|huntsville|conroe|the\s+woodlands|katy|sugar\s+land|pearland|galveston|baytown|arlington|plano|frisco|irving|garland|denton|mckinney|grand\s+prairie|mesquite|allen|carrollton|richardson|lewisville|round\s+top|kerrville|fredericksburg|boerne|del\s+rio|eagle\s+pass|uvalde|bay\s+city|el\s+campo|wharton|cuero|yoakum|port\s+lavaca|beeville|kingsville|alice|rockport|portland|oklahoma|louisiana|new\s+mexico|arkansas|california|florida|georgia|arizona|colorado|nevada|new\s+york|illinois|ohio|michigan|tennessee|alabama|mississippi|kansas|missouri|carolina|virginia|washington|oregon|utah|indiana|kentucky|pennsylvania|new\s+jersey|massachusetts|minnesota|wisconsin|iowa|nebraska)\b/;

const MARKER = /^(?:area|tx|texas|city|county|town|metro|region)$/;
const FILLER = new Set(["the", "your", "this", "that", "same", "my", "a", "an", "of", "el", "la", "area"]);

const PLAINLY_FAR = /\b(?:too\s+far|out\s+of\s+town|not\s+(?:in|near|from|around)\s+austin|far\s+(?:away\s+)?from\s+austin|outside\s+(?:of\s+)?(?:the\s+)?austin|nowhere\s+near\s+austin|no\s+(?:estoy|vivo)\s+en\s+austin|lejos\s+de\s+austin|fuera\s+de\s+austin)\b/;

const WHERE_SAID = /\b(?:i'?m|im|i\s+am|we'?re|we\s+are|i\s+live|we\s+live|i\s+stay|located|based|vivo|estoy|estamos)\s+(?:all\s+the\s+way\s+|way\s+|out\s+|down\s+|up\s+)?(?:in|near|by|around|en|cerca\s+de)\s+((?:[a-z.'-]+\s*){1,6})/g;

export function saysFarFromAustin(text: string): boolean {
  const t = String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[,!?;:()]/g, " ");
  if (PLAINLY_FAR.test(t)) return true;
  for (const m of t.matchAll(WHERE_SAID)) {
    const words = m[1].trim().split(/\s+/).filter(Boolean);
    const place = words.join(" ");
    if (AUSTIN_AREA.test(place)) continue;
    const at = words.findIndex((w) => MARKER.test(w));
    if (at > 0) {
      const before = words.slice(0, at).filter((w) => !FILLER.has(w));
      if (before.length && !/^(?:same|your|this|that)$/.test(before[0])) return true;
      continue;
    }
    if (FAR_PLACES.test(words.filter((w) => !FILLER.has(w)).join(" "))) return true;
  }
  return false;
}
