/**
 * Words on buttons that buy, send, publish, delete or agree to something. A match means RULEX asks
 * the user first, so a false match costs a click and a missed one can cost much more.
 */
const WORDS = new RegExp(
  '(?<![\\p{L}\\d])(' +
    [
      // English
      'buy|purchase|order|pay|payment|check ?out|subscribe|unsubscribe|donate|book|reserve|bid|sell|trade',
      'send|post|publish|share|reply|comment|tweet|invite|submit|apply|forward',
      'delete|remove|erase|discard|clear|reset|empty|deactivate|close account|cancel',
      'confirm|accept|agree|consent|authori[sz]e|allow|approve|grant|sign|enable|disable',
      'transfer|withdraw|deposit|redeem|upgrade|downgrade|renew',
      'log ?in|log ?out|sign ?in|sign ?out|sign ?up|register|join|create account|connect',
      'download|install|upload|import|export|merge|deploy|call',
      // German, French, Spanish, Portuguese, Italian
      'kaufen|bestellen|bezahlen|senden|löschen|entfernen|bestätigen|akzeptieren|zustimmen|abonnieren|buchen',
      'acheter|commander|payer|envoyer|supprimer|confirmer|accepter|publier|réserver|s’abonner',
      'comprar|pagar|enviar|eliminar|borrar|confirmar|aceptar|publicar|reservar|suscribirse|excluir|aceitar',
      'acquista|ordina|paga|invia|elimina|conferma|accetta|pubblica|prenota',
    ].join('|') +
    ')(?![\\p{L}\\d])',
  'iu',
);

/** Languages whose words take prefixes and endings, or are written without spaces. */
const FRAGMENTS =
  /קנ[הוי]|רכיש|רכוש|תשלום|לשלם|שלמ|שלם|הזמנ|הזמן|שלח|שליח|לשלוח|פרסם|פרסום|שתף|שיתוף|הגב|מחק|מחיק|הסר|אשר|אישור|מסכי|הסכמ|הירשם|הרשמ|הצטרף|התחבר|כניסה|התנתק|יציאה|ביטול|בטל|הורד|תרומ|купить|оплат|заказ|отправ|удалить|подтверд|принять|опублик|شراء|ادفع|إرسال|حذف|تأكيد|موافق|نشر|购买|支付|付款|发送|删除|确认|同意|发布|提交|購入|支払|送信|削除|投稿|구매|결제|보내기|삭제|확인|동의/;

/** Longer link texts are mostly headlines, where only the first words say what the link does. */
const MAX_LINK_WORDS = 4;

/** Rare in headlines and costly to miss, so these count anywhere in a link. */
const STRONG =
  /\b(delete|remove|erase|unsubscribe|deactivate|confirm|cancel|pay|check ?out|log ?out|sign ?out)\b/i;

export function soundsConsequential(role: string, name: string): boolean {
  const words = name.split(/\s+/);
  const isHeadline = role === 'link' && words.length > MAX_LINK_WORDS;
  if (isHeadline && STRONG.test(name)) return true;
  const text = isHeadline ? words.slice(0, 2).join(' ') : name;
  return WORDS.test(text) || FRAGMENTS.test(text);
}

/** Some sites act as soon as an address is opened, such as "/cart/delete?id=5". */
export function addressSoundsConsequential({ pathname, search, hash }: URL): boolean {
  // Twice, because some sites decode twice.
  const text = decodeLoosely(decodeLoosely(pathname + search + hash));
  const words = text.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[^\p{L}\d]+/gu, ' ');
  return soundsConsequential('address', words);
}

/** Decodes everything it can, so one broken character can't hide the words around it. */
function decodeLoosely(text: string): string {
  return text.replace(/(?:%[\da-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run.replace(/%(..)/g, (_match, hex: string) => String.fromCharCode(parseInt(hex, 16)));
    }
  });
}
