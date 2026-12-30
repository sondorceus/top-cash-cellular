// =========================================================================
// Spanish for the Messenger wizard.
// =========================================================================
// The wizard (app/api/manychat/flow) writes its messages and button captions
// in English. When the seller writes Spanish, the finished block is put
// through here on its way out: every wizard sentence and caption has a
// Spanish version below. Text that isn't one of the wizard's own sentences
// (an AI reply, which already answers in the seller's language) passes
// through untouched. Prices, model names and dates are never altered.
// =========================================================================

// Words that only a Spanish speaker types, and words that only an English
// speaker types. A message is judged by which side has more of them; a message
// with neither (a bare model name, a phone number) says nothing about language.
const ES_WORDS = /\b(hola|buenas|buenos|gracias|quiero|quisiera|tengo|vendo|vender|vendes|compran|compras|comprar|cuanto|cuánto|precio|pagan|pagas|telefono|teléfono|celular|reloj|sellado|sellada|sellados|nuevo|nueva|usado|usada|desbloqueado|desbloqueados|liberado|roto|rota|quebrado|bueno|buena|buenos|por favor|cómo|donde|dónde|necesito|puedo|pueden|tienes|tienen|estan|están|estoy|español|espanol|cotizar|cotizacion|cotización|oferta|efectivo|mañana|menú|opciones|botones|empezar|iniciar|equipo|equipos|los|las|el|un|una|y|de|del|que|es|en|para|por|mi|pero|tambien|también|sí|hay|está|estan|tienen|parece|creo|ahi|ahí|aqui|aquí|eso|esto|muy|más|mas|bien|problema|perfecto|perfecta|perfectas|perfectos|condicion|condición|condiciones|marca|acceso|contraseña|comida|lo|le|te|nos|uno|dos|tres|cuatro|cinco|cada|otro|otra|todos|todo|nada|algo|tal|vez|solo|encontrado|encontré|modelo|modelos)\b/gi;
const EN_WORDS = /\b(the|you|your|how|what|where|when|which|who|why|do|does|did|is|are|was|it|its|this|that|my|i|im|have|has|got|sell|selling|sale|buy|buying|much|many|can|could|would|will|please|thanks|thank|hello|hi|hey|yes|yeah|yep|ok|okay|want|need|for|with|and|or|not|good|great|fair|mint|sealed|new|used|broken|cracked|unlocked|locked|like|quote|offer|price|worth|cash|phone|phones|watch|watches|store|today|tomorrow|start|over|again|options|buttons|get|started|trade|take|pay|paid|meet|ship|shipping|there|here|still|about|just|one|two|three|some|any)\b/gi;

function score(text: string): { es: number; en: number } {
  if (!text) return { es: 0, en: 0 };
  const es = (text.match(ES_WORDS) || []).length + (/[ñ¿¡]/i.test(text) ? 2 : 0) + (/[áéíóú]/i.test(text) ? 1 : 0);
  const en = (text.match(EN_WORDS) || []).length;
  return { es, en };
}
// One of these alone is enough: nobody writing English opens with "Hola" or
// "Un iPhone 15". A seller who wrote both was asked the storage and the
// condition in English (2026-12-20).
const ES_SURE = /(?:^|[^a-záéíóúñ])(?:hola|buenas|buenos\s+d[ií]as|gracias|tengo|vendo|quiero|quisiera|cu[aá]nto|nuevo|nueva|usado|usada|sellado|sellada|bloqueado|desbloqueado|liberado|tel[eé]fono|celular|(?:un|una|mi|el|mis|unos)\s+(?:i\s?phone|ipad|samsung|galaxy|macbook|pixel|apple\s+watch|ps5|xbox|switch))(?![a-záéíóúñ])/i;
// Plainly Spanish: two Spanish signs (or one sure one) and not one English word.
export function looksSpanish(text: string): boolean {
  const s = score(text);
  return s.en === 0 && (s.es >= 2 || ES_SURE.test(text || ""));
}
// English: at least one English word and more of them than Spanish ones.
export function looksEnglish(text: string): boolean {
  const s = score(text);
  return s.en > 0 && s.en > s.es;
}

const CAPTIONS: Record<string, string> = {
  "Type it (fastest)": "Escribirlo (rápido)",
  "Samsung Galaxy": "Samsung Galaxy",
  "Game console": "Consola",
  "Several devices": "Varios equipos",
  "Something else": "Otra cosa",
  "Start over": "Empezar de nuevo",
  "Proceed": "Continuar", "Show the result": "Ver el resultado",
  "Sealed / New": "Sellado / Nuevo",
  "Opened, never used": "Abierto, sin usar", "New, open box": "Nuevo, caja abierta",
  "Like New": "Como nuevo",
  "Good": "Bueno",
  "Fair": "Regular",
  "Broken / Cracked": "Roto / Quebrado",
  "Unlocked": "Desbloqueado",
  "It's unlocked": "Está desbloqueado",
  "Other carrier": "Otra compañía",
  "Not sure": "No sé",
  "All good": "Todo bien",
  "Weak battery": "Batería débil",
  "No charger": "Sin cargador",
  "Both": "Ambos",
  "Wi-Fi only": "Solo Wi-Fi",
  "Wi-Fi + Cellular": "Wi-Fi + Celular",
  "Disc drive": "Con disco",
  "Digital (no disc)": "Digital (sin disco)",
  "Standard": "Estándar",
  "Type it again": "Escribir otra vez",
  "Pick it with buttons": "Usar los botones",
  "Show the reply": "Ver respuesta",
  "Full menu": "Menú completo",
  "Get instant quote": "Cotizar al instante",
  "Pick my console": "Elegir mi consola",
};

export function esCaption(caption: string): string {
  if (CAPTIONS[caption]) return CAPTIONS[caption];
  const only = caption.match(/^Only (.+)$/);
  if (only) return `Solo ${only[1]}`.slice(0, 20);
  const pick = caption.match(/^Pick my (.+)$/);
  if (pick) return `Elegir mi ${pick[1]}`.slice(0, 20);
  return caption;
}

// Whole wizard sentences, exact.
const SENTENCES: [string, string][] = [
  ["Type your device in one message, like:\n\niPhone 15 Pro 256 good unlocked\n\nSeveral? One per line.",
   "Escribe tu equipo en un solo mensaje, así:\n\niPhone 15 Pro 256 bueno desbloqueado\n\n¿Varios? Uno por línea."],
  ["How much storage does it have?", "¿Cuánto almacenamiento tiene?"],
  ["What condition is it in?", "¿En qué condición está?"],
  ["Is it locked to a carrier?", "¿Está bloqueado a una compañía?"],
  ["Which carrier is it locked to?", "¿A qué compañía está bloqueado?"],
  ["No need to erase it yourself — we wipe it together when we meet. Just have your Apple ID password handy so Find My can come off.",
    "No hace falta que lo borres tú — lo borramos juntos cuando nos veamos. Solo ten a la mano la contraseña de tu Apple ID para quitar Buscar."],
  ["No need to erase it yourself — we wipe it together when we meet. Just have your Google account password handy so the account lock can come off.",
    "No hace falta que lo borres tú — lo borramos juntos cuando nos veamos. Solo ten a la mano la contraseña de tu cuenta de Google para quitar el bloqueo de la cuenta."],
  ["No need to erase it yourself — we wipe it together when we meet. Just have your account password handy to sign out.",
    "No hace falta que lo borres tú — lo borramos juntos cuando nos veamos. Solo ten a la mano la contraseña de tu cuenta para cerrar sesión."],
  ["That's an automated estimate. I'll double check it myself and it can go up or down a little.",
   "Ese es un estimado automático. Yo mismo lo reviso y puede subir o bajar un poco."],
  ["Tap Proceed to move forward.", "Toca Continuar para seguir."],
  ["Tap Proceed and a real person will text you an offer.", "Toca Continuar y una persona de nuestro equipo te enviará una oferta."],
  ["That's a big list. A real person will go through it and get back to you here soon.", "Es una lista grande. Una persona de nuestro equipo la revisará y te responderá aquí pronto."],
  ["Send the IMEI (dial *#06#) so I can check the carrier.", "Envía el IMEI (marca *#06#) para revisar la compañía."],
  ["Send the IMEI (dial *#06#) and I'll check.", "Envía el IMEI (marca *#06#) y lo reviso."],
  ["A real person will text you your exact offer soon to set up a quick Austin meetup, with cash the same day.",
   "Una persona de nuestro equipo te enviará pronto tu oferta exacta por mensaje de texto para coordinar un encuentro rápido en Austin, con pago en efectivo el mismo día."],
  ["What storage are they?", "¿Qué almacenamiento tienen?"],
  ["What storage is it?", "¿Qué almacenamiento tiene?"],
  ["What condition are they in?", "¿En qué condición están?"],
  ["Are they locked to a carrier?", "¿Están bloqueados a una compañía?"],
  ["Are they Wi-Fi only, or Wi-Fi + Cellular?", "¿Son solo Wi-Fi, o Wi-Fi + Celular?"],
  ["Is it Wi-Fi only, or Wi-Fi + Cellular?", "¿Es solo Wi-Fi, o Wi-Fi + Celular?"],
  ["Are they the disc or digital edition?", "¿Son con lector de disco o edición digital?"],
  ["Is it the disc or digital edition?", "¿Es con lector de disco o edición digital?"],
  ["Good news: that IMEI shows it's unlocked.", "Buenas noticias: ese IMEI muestra que está desbloqueado."],
  ["Thanks. I couldn't read the lock status from that IMEI.", "Gracias. No pude leer el estado de bloqueo de ese IMEI."],
  [" We mostly meet in the North Austin area.", " Normalmente nos vemos en el norte de Austin."],
  [" I'm mobile, mostly north Austin, and we meet at a public spot.", " Ando en movimiento, casi siempre por el norte de Austin, y nos vemos en un lugar público."],
  ["Hey, one sec. I'm letting the person who was helping you know, and they'll answer you right here. If you want a price on something else, type MENU.", "Hola, un momento. Le aviso a la persona que te estaba atendiendo y te responde por aquí. Si quieres precio de otro equipo, escribe MENU."],
  ["I'll text you shortly with your exact offer and set up a quick meetup, cash on the spot.", "Te escribo en un rato con tu oferta exacta y coordinamos un encuentro rápido, pago en efectivo en el momento."],
  ["Got it, the front. Let me get you a real number on that. What's the best number to text you?", "Listo, el frente. Déjame conseguirte un precio real. ¿Cuál es el mejor número para enviarte un mensaje de texto?"],
  ["Got it, the back. Let me get you a real number on that. What's the best number to text you?", "Listo, la parte de atrás. Déjame conseguirte un precio real. ¿Cuál es el mejor número para enviarte un mensaje de texto?"],
  ["Got it, the front and back. Let me get you a real number on that. What's the best number to text you?", "Listo, el frente y la parte de atrás. Déjame conseguirte un precio real. ¿Cuál es el mejor número para enviarte un mensaje de texto?"],
  ["Wi-Fi only, or Wi-Fi + Cellular?", "¿Solo Wi-Fi, o Wi-Fi + Celular?"],
  ["Disc drive or digital edition?", "¿Con lector de disco o edición digital?"],
  ["Which chip does it have?", "¿Qué chip tiene?"],
  ["How much memory (RAM)?", "¿Cuánta memoria (RAM)?"],
  ["Anything we should know about the battery or charger?", "¿Algo que debamos saber de la batería o el cargador?"],
  ["Please choose one:", "Elige una opción:"],
  ["This price is good for 14 days. Tap Proceed to lock it in, or type any question.",
   "Este precio es válido por 14 días. Toca Continuar para asegurarlo, o escribe cualquier pregunta."],
  ["These prices are good for 14 days. Tap Proceed to lock them in, or type any question.",
   "Estos precios son válidos por 14 días. Toca Continuar para asegurarlos, o escribe cualquier pregunta."],
  ["Sorry, we couldn't match that to a model. Try it like this: iPhone 15 Pro 256 good unlocked. Or use the buttons below.",
   "No pudimos identificar ese modelo. Intenta así: iPhone 15 Pro 256 bueno desbloqueado. O usa los botones de abajo."],
  ["Thanks. A real person will text you an offer soon.", "Gracias. Una persona de nuestro equipo te enviará una oferta pronto."],
  ["No problem. We buy more than what's on the list.\n\nReply with the best number to text you and what you have, and we'll send you an offer.",
   "Sin problema. Compramos más de lo que está en la lista.\n\nResponde con el mejor número para enviarte un mensaje de texto y qué tienes, y te mandamos una oferta."],
  ["Which model exactly?", "¿Qué modelo exactamente?"],
  ["Thanks for the message. Our team will follow up with you shortly.", "Gracias por tu mensaje. Nuestro equipo te responderá en breve."],
  ["Thanks for your patience. Our team will follow up with you shortly.", "Gracias por tu paciencia. Nuestro equipo te responderá en breve."],
  ["Thanks for the message. We'll get back to you shortly.", "Gracias por tu mensaje. Te respondemos en breve."],
  ["Thanks for your patience. We'll get back to you shortly.", "Gracias por tu paciencia. Te respondemos en breve."],
  ["One moment while we check on that for you.", "Un momento mientras lo revisamos."],
  ["Still checking. One more moment.", "Seguimos revisando. Un momento más."],
  // The welcome carries both languages; a Spanish seller ("Empezar") gets
  // it in Spanish only (2026-12-21).
  ["Top Cash Cellular: type or select your device to see its value. iPhone 13 and up, locked or unlocked.\n\nEscribe o selecciona tu equipo para ver su valor.",
   "Top Cash Cellular. Escribe o selecciona tu equipo para ver su valor. iPhone 13 en adelante, bloqueado o desbloqueado."],
  ["No problem. A real person will message you right here on Messenger soon.", "Sin problema. Una persona de nuestro equipo te escribirá aquí por Messenger pronto."],
  ["We didn't catch a phone number there. Please reply with your 10-digit number and a real person will text you.",
   "No vimos un número de teléfono. Responde con tu número de 10 dígitos y una persona de nuestro equipo te escribirá."],
  ["Let's start again.", "Empecemos de nuevo."],
  ["You did it! 🎉", "¡Lo lograste! 🎉"],
  ["Got it.", "Listo."],
  ["Great. What's the best number to text you?", "Perfecto. ¿Cuál es el mejor número para enviarte un mensaje de texto?"],
  ["Got the IMEI. What's the best number to text you?", "Recibimos el IMEI. ¿Cuál es el mejor número para enviarte un mensaje de texto?"],
  ["Carrier not sure? We'll need the IMEI to verify it (dial *#06#).", "¿No sabes la compañía? Necesitamos el IMEI para verificarla (marca *#06#)."],
  [" Send your IMEI (dial *#06#) so we can verify the carrier.", " Envía tu IMEI (marca *#06#) para verificar la compañía."],
  ["— priced by hand", "— se cotiza a mano"],
  ["Looking up that IMEI. One moment.", "Buscando ese IMEI. Un momento."],
  ["Still looking it up. One more moment.", "Seguimos buscando. Un momento más."],
  ["That lookup is taking too long. Tell us the model and storage and we'll price it, or our team will confirm it from the IMEI.", "La búsqueda está tardando. Dinos el modelo y el almacenamiento y lo cotizamos, o nuestro equipo lo confirma con el IMEI."],
  ["That IMEI looks off by a digit. Please check it (dial *#06#) and send it again.", "Ese IMEI parece tener un dígito mal. Revísalo (marca *#06#) y envíalo otra vez."],
  ["No problem. Open Settings > General > About and look at Capacity, then tap it below. Or dial *#06# and send us the IMEI, and we'll look it up.", "No hay problema. Abre Configuración > General > Información y mira Capacidad, luego tócala abajo. O marca *#06# y envíanos el IMEI, y lo buscamos."],
  ["No problem. Dial *#06# on the phone and send us the IMEI. We'll tell you exactly what it is.\n\nNo IMEI (MacBook, Wi-Fi iPad)? Send the serial number instead.", "No hay problema. Marca *#06# en el teléfono y envíanos el IMEI. Te decimos exactamente cuál es.\n\n¿No tiene IMEI (MacBook, iPad Wi-Fi)? Envía el número de serie."],
  ["Type each one on its own line with what's missing (like: iPhone 15 Pro Max 256 good unlocked) and we'll price them now. Or tap Proceed and we'll text you.", "Escribe cada uno en su propia línea con lo que falta (así: iPhone 15 Pro Max 256 bueno desbloqueado) y los cotizamos ahora. O toca Continuar y te escribimos."],
  ["No problem. Good is normal light wear, Fair is scratches or dents, Broken is cracked or not working right. Tap the closest one.", "No hay problema. Bueno es uso normal, Regular es rayones o golpes, Roto es estrellado o que no funciona bien. Toca la más cercana."],
  ["No problem. Tap the closest one below.", "No hay problema. Toca la más cercana abajo."],
  ["Open Settings > Device care > Storage and look at the total, like 256 GB, then tap it below.", "Abre Configuración > Mantenimiento del dispositivo > Almacenamiento, mira el total (como 256 GB) y tócalo abajo."],
  ["Open Settings > Storage and look at the total, like 128 GB, then tap it below.", "Abre Configuración > Almacenamiento, mira el total (como 128 GB) y tócalo abajo."],
  ["Click the Apple menu > About This Mac and look at Storage, then tap it below.", "Haz clic en el menú Apple > Acerca de esta Mac, mira Almacenamiento y tócalo abajo."],
  ["Open Settings > General > About and look at Capacity, then tap it below.", "Abre Configuración > General > Información, mira Capacidad y tócalo abajo."],
  [" Or dial *#06# and send us the IMEI, and we'll look it up.", " O marca *#06# y envíanos el IMEI, y lo buscamos."],
  ["Our IMEI check didn't show the storage.", "La revisión del IMEI no mostró el almacenamiento."],
  ["Tap the closest one below.", "Toca la más cercana abajo."],
  ["Is it sealed in the box, opened but never used, or used?", "¿Está sellado en su caja, abierto pero sin usar, o usado?"],
  ["No problem. ", "No hay problema. "],
  ["Type what's missing and we'll price it now, or tap Proceed and we'll text you.", "Escribe lo que falta y lo cotizamos ahora, o toca Continuar y te escribimos."],
  // The backup replies (lib/chat-fallback.ts), said when the AI is down: a
  // Spanish seller asked a question and got them in English (2026-12-26).
  ["sorry about the wait — a real person on our team will read this and get back to you here soon.", "perdón por la espera — una persona de nuestro equipo va a leer esto y te responde aquí pronto."],
  ["drop your number if you'd rather get a text.", "deja tu número si prefieres que te escriban por texto."],
  ["you don't have to erase it first — we wipe it together when we meet, or when it lands if you ship it. just have the password of the Apple ID or Google account on it handy so the lock can come off.",
    "no tienes que borrarlo antes — lo borramos juntos cuando nos veamos, o cuando llegue si lo envías. solo ten a la mano la contraseña del Apple ID o de la cuenta de Google que tiene para quitar el bloqueo."],
  ["we can help with pricing, how the buyback works, payment, or what we buy.", "te ayudamos con precios, cómo funciona la compra, el pago o qué compramos."],
  ["tell us what you've got — model, storage, condition.", "dinos qué tienes — modelo, almacenamiento y condición."],
  ["tell us the model, storage and condition.", "dinos el modelo, el almacenamiento y la condición."],
  ["drop your number and we'll text you a real offer.", "deja tu número y te mandamos una oferta real por texto."],
  ["drop your number and we'll text you the label.", "deja tu número y te mandamos la guía por texto."],
  ["we buy MacBooks — Air and Pro, M1 and newer.", "compramos MacBooks — Air y Pro, M1 en adelante."],
  ["we buy PS4, PS5, Xbox One, Xbox Series S/X and Switch.", "compramos PS4, PS5, Xbox One, Xbox Series S/X y Switch."],
  ["drop your number and we'll text you the real offer.", "deja tu número y te mandamos la oferta real por texto."],
  ["drop your number too and we'll text you the offer.", "deja tu número también y te mandamos la oferta por texto."],
  ["we buy iPhones — 11 and newer price instantly, older ones we quote by hand.", "compramos iPhones — del 11 en adelante con precio al instante, los más viejos los cotizamos a mano."],
  ["we buy Galaxy S20 and newer, plus the Z Fold and Z Flip.", "compramos Galaxy S20 en adelante, y también el Z Fold y el Z Flip."],
  ["which one have you got?", "¿cuál tienes?"],
  ["welcome to top cash.", "bienvenido a top cash."],
  ["what have you got to sell?", "¿qué tienes para vender?"],
  ["we buy cracked and water-damaged too — the number is lower than a clean one, but we still buy it.", "también compramos con pantalla rota o daño de agua — el precio es menor que uno limpio, pero lo compramos."],
  ["tell us what's wrong with it.", "dinos qué tiene."],
  ["our team has your details and will text you.", "el equipo ya tiene tus datos y te va a escribir."],
  ["your latest quote: ", "tu última cotización: "],
  [" — it holds 14 days from when we quoted it.", " — vale 14 días desde que la dimos."],
  ["got the photo — our team will take a look.", "recibimos la foto — el equipo la revisa."],
  [" what model is it, and how much storage?", " ¿qué modelo es y cuánto almacenamiento tiene?"],
  ["whenever you're ready, just tell us what you've got.", "cuando quieras, dinos qué tienes."],
  ["anytime.", "con gusto."],
  ["drop your name and the best number or email and our team will text you back.", "deja tu nombre y el mejor número o correo y el equipo te escribe."],
  ["we pay cash, Cash App, Zelle or BTC — your pick.", "pagamos en efectivo, Cash App, Zelle o BTC — tú eliges."],
  ["local austin handoffs get paid on the spot.", "en Austin, en persona, se paga en el momento."],
  ["shipped devices get paid the day we inspect them.", "lo que llega por correo se paga el día que lo revisamos."],
  ["no problem, we buy by mail too: we send a free prepaid FedEx label and pay you the day it lands. you can get your quote and the label at topcashcellular.com/go.", "sin problema, también compramos por correo: te mandamos una guía prepagada de FedEx gratis y te pagamos el día que llega. tu cotización y la guía están en topcashcellular.com/go."],
  // A seller who says nobody followed up (2026-12-24, 2026-12-26).
  ["Sorry about that — I just flagged this to a real person on our team, and they'll get back to you shortly.", "Perdón por eso — acabo de avisarle a una persona de nuestro equipo y te responde en breve."],

];

const STEP_ES: Record<string, string> = {
  storage: "almacenamiento", condition: "condición", carrier: "compañía", connectivity: "conexión",
  disc: "disco", processor: "chip", memory: "memoria", extras: "batería/cargador",
  // the words the wizard's "need …" line uses since 2026-12-14 (stepWord)
  "storage size": "almacenamiento", "which version": "qué versión", RAM: "memoria",
};
// "Dec 28" -> "28 dic", the lock date the way a Spanish seller reads it.
const MONTH_ES: Record<string, string> = { Jan: "ene", Feb: "feb", Mar: "mar", Apr: "abr", May: "may", Jun: "jun", Jul: "jul", Aug: "ago", Sep: "sep", Oct: "oct", Nov: "nov", Dec: "dic" };
const esDay = (d: string) => d.replace(/^([A-Z][a-z]{2}) (\d{1,2})$/, (_m, mo, day) => `${day} ${MONTH_ES[mo] || mo}`);
// Option labels as they appear inside a spec line: after " · " or "(".
const LABELS = ["Sealed / New", "New, open box", "Like New", "Good", "Fair", "Broken / Cracked", "Unlocked", "Other carrier", "Not sure"];

export function esText(text: string): string {
  let t = text;
  for (const [en, es] of SENTENCES) if (t.includes(en)) t = t.split(en).join(es);

  t = t.replace(/, or (\$[\d,]+) if it's unlocked\./, (_m, amt) => `, o ${amt} si está desbloqueado.`);
  // The offer, in the owner's voice (2026-12-19). The lot's head first.
  t = t.replace(/I can offer (\$[\d,]+)( so far)? for your (\d+) devices?:/, (_m, amt, far, n) => `Te puedo ofrecer ${amt}${far ? " hasta ahora" : ""} por ${n === "1" ? "tu equipo" : `tus ${n} equipos`}:`);
  t = t.replace(/^Got it, (\d+) devices?:/m, (_m, n) => `Listo, ${n} ${n === "1" ? "equipo" : "equipos"}:`);
  t = t.replace(/I can offer (\$[\d,]+) for your (.+?)\.(?=\n|$)/, (_m, amt, what) => `Te puedo ofrecer ${amt} por tu ${what}.`);
  t = t.replace(/Tap Both to sell it with the (.+)\./, (_m, d) => `Toca Ambos para venderlo junto con el ${d}.`);
  t = t.replace(/It's new and never used, so a real person will price your (.+) to get you the most for it\. What's the best number to text you\?/,
    (_m, label) => `Es nuevo y sin usar, así que una persona de nuestro equipo cotiza tu ${label} para que recibas lo máximo. ¿Cuál es el mejor número para enviarte un mensaje de texto?`);
  t = t.replace(/I'm not too sure on that one\. With damage it depends on what's wrong, so a real person will look at your (.+) and get you a real number\. What's the best number to text you\?/,
    (_m, label) => `No estoy muy seguro con ese. Con daño depende de lo que tenga, así que una persona de nuestro equipo revisa tu ${label} y te da un precio real. ¿Cuál es el mejor número para enviarte un mensaje de texto?`);
  t = t.replace(/I'm not too sure on that one, so a real person will price your (.+) and get you the most for it\. What's the best number to text you\?/,
    (_m, label) => `No estoy muy seguro con ese, así que una persona de nuestro equipo cotiza tu ${label} para que recibas lo máximo. ¿Cuál es el mejor número para enviarte un mensaje de texto?`);
  t = t.replace(/A real person prices the (.+) by hand so you get the most for it\. What's the best number to text you\?/,
    (_m, label) => `Una persona de nuestro equipo cotiza el ${label} a mano para que recibas lo máximo. ¿Cuál es el mejor número para enviarte un mensaje de texto?`);
  // A lot's one question, naming the devices it is about.
  const esSubj = (s: string) => s.replace(/\bthe (\d+) /g, "los $1 ").replace(/\bthe /g, "el ").replace(/ and /g, " y ");
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  t = t.replace(/^What storage (is|are) (the .+)\?$/m, (_m, v, s) => `¿Qué almacenamiento tiene${v === "are" ? "n" : ""} ${esSubj(s)}?`);
  t = t.replace(/^What condition (is|are) (the .+) in\?$/m, (_m, v, s) => `¿En qué condición está${v === "are" ? "n" : ""} ${esSubj(s)}?`);
  t = t.replace(/^(Is|Are) (the .+) locked to a carrier\?$/m, (_m, v, s) => `¿${cap(esSubj(s))} ${v === "Are" ? "están bloqueados" : "está bloqueado"} a una compañía?`);
  t = t.replace(/^(Is|Are) (the .+) Wi-Fi only, or Wi-Fi \+ Cellular\?$/m, (_m, v, s) => `¿${cap(esSubj(s))} ${v === "Are" ? "son" : "es"} solo Wi-Fi, o Wi-Fi + Celular?`);
  t = t.replace(/^(Is|Are) (the .+) the disc or digital edition\?$/m, (_m, v, s) => `¿${cap(esSubj(s))} ${v === "Are" ? "son" : "es"} con lector de disco o edición digital?`);
  t = t.replace(/^The (.+) comes in (.+)\. Which is yours\?/m, (_m, d, s) => `El ${d} viene en ${s.replace(/ or /, " o ")}. ¿Cuál es el tuyo?`);
  t = t.replace(/Selling the (.+) too\? Tap Both\./, (_m, d) => `¿Vendes también el ${d}? Toca Ambos.`);
  t = t.replace(/That IMEI shows it's still locked(?: to (.+?))?, so this is our best price on it\./, (_m, c) => `Ese IMEI muestra que sigue bloqueado${c ? ` con ${c}` : ""}, así que este es nuestro mejor precio.`);
  t = t.replace(/^That IMEI is an (.+), not the (.+)\.\n\n/, (_m, a, b) => `Ese IMEI es de un ${a}, no del ${b}.\n\n`);
  t = t.replace(/Paid off and unlocked\? Then it's (\$[\d,]+)\. Tap It's unlocked\./,
    (_m, amt) => `¿Ya está pagado y desbloqueado? Entonces son ${amt}. Toca Está desbloqueado.`);
  t = t.replace(/We price the (.+) by hand so you get the most for it\.\n\nReply with the best number to text you and we'll send your exact offer\./,
    (_m, label) => `El ${label} lo cotizamos a mano para que recibas lo máximo.\n\nResponde con el mejor número para enviarte un mensaje de texto y te mandamos tu oferta exacta.`);
  t = t.replace(/Your lot: (\d+) devices, (\$[\d,]+) so far \((\d+) still to price\)/,
    (_m, n, total, left) => `Tu lote: ${n} equipos, ${total} hasta ahora (${left === "1" ? "falta 1" : `faltan ${left}`} por cotizar)`);
  t = t.replace(/Your lot: (\d+) devices, (\$[\d,]+) total/, (_m, n, total) => `Tu lote: ${n} equipos, ${total} en total`);
  t = t.replace(/Your lot: (\d+) devices\.( We'll price these by hand\.)?/, (_m, n, hand) => `Tu lote: ${n} equipos.${hand ? " Estos los cotizamos a mano." : ""}`);
  t = t.replace(/ each = /g, " c/u = ");
  t = t.replace(/^Got it: (.+)\.\n\n/, (_m, d) => `Listo: ${d}.\n\n`);
  t = t.replace(/^That IMEI is a (.+), not the (.+)\.\n\n/, (_m, a, b) => `Ese IMEI es de un ${a}, no del ${b}.\n\n`);
  t = t.replace(/^Your IMEI shows (.+)\.\n\n/, (_m, c) => `Tu IMEI muestra ${c}.\n\n`);
  t = t.replace(/^Got it\. /, "Listo. ");
  t = t.replace(/Do you have both, the (.+) and the (.+)\?/, (_m, a, b) => `¿Tienes los dos, el ${a} y el ${b}?`);
  t = t.replace(/Got it\. If we quoted you (\$[\d,]+) in the last 14 days, it stands\. The owner will confirm it here shortly\./,
    (_m, amt) => `Entendido. Si te cotizamos ${amt} en los últimos 14 días, se respeta. El dueño lo confirmará aquí en breve.`);
  t = t.replace(/— need (.+)$/gm, (_m, list: string) => `— falta: ${list.split(" + ").map((w) => STEP_ES[w] || w).join(" + ")}`);
  t = t.replace(/…and (\d+) more/, (_m, n) => `…y ${n} más`);
  t = t.replace(/Which (.+) do you have\?/, (_m, noun: string) => `¿Qué ${noun === "console" ? "consola" : noun} tienes?`);
  t = t.replace(/Your price is locked(?: until ([^.\n]+?))?\. /, (_m, until?: string) => `Tu precio quedó asegurado${until ? ` hasta el ${esDay(until)}` : ""}. `);
  t = t.replace(/I'll text you shortly to go over the (\$[\d,]+) and set up a quick meetup, cash on the spot\./,
    (_m, amt) => `Te escribo en un rato para revisar los ${amt} y coordinar un encuentro rápido, pago en efectivo en el momento.`);
  t = t.replace(/I'm not too sure on that one\. Is it the front or the back that's cracked on the (.+?)\? The back is an easy fix, so I can pay more for that\./,
    (_m, label) => `No estoy muy seguro con ese. ¿Lo quebrado del ${label} es el frente o la parte de atrás? La parte de atrás es fácil de arreglar, así que puedo pagar más por eso.`);
  t = t.replace(/A real person will text you soon to review your (\$[\d,]+) estimate and set up a quick Austin meetup, with cash the same day\./,
    (_m, amt) => `Una persona de nuestro equipo te escribirá pronto para revisar tu estimado de ${amt} y coordinar un encuentro rápido en Austin, con pago en efectivo el mismo día.`);
  t = t.replace(/A real person will text you soon about your (\$[\d,]+) offer to set up a quick Austin meetup, with cash the same day\./,
    (_m, amt) => `Una persona de nuestro equipo te escribirá pronto por mensaje de texto sobre tu oferta de ${amt} para coordinar un encuentro rápido en Austin, con pago en efectivo el mismo día.`);
  t = t.replace(
    /Your price is locked(?: until ([^.\n]+?))?\. We'll text(?: your (\$[\d,]+) offer| your exact offer) to set up a quick Austin meetup, with cash the same day\./,
    (_m, until?: string, offer?: string) =>
      `Tu precio quedó asegurado${until ? ` hasta el ${esDay(until)}` : ""}. Te enviaremos por mensaje de texto ${offer ? `tu oferta de ${offer}` : "tu oferta exacta"} para coordinar un encuentro rápido en Austin, con pago en efectivo el mismo día.`);
  t = t.replace(/We'll text your exact offer to set up a quick Austin meetup, with cash the same day\./,
    "Te enviaremos por mensaje de texto tu oferta exacta para coordinar un encuentro rápido en Austin, con pago en efectivo el mismo día.");

  for (const label of LABELS) {
    const esc = label.replace(/[/\\^$*+?.()|[\]{}]/g, "\\$&");
    t = t.replace(new RegExp(`(?<=· |\\()${esc}(?= ·|\\)|\\n|$)`, "g"), CAPTIONS[label]);
  }
  return t;
}
