const EMAIL_PATTERN = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/;
const MAX_SUBJECT_LENGTH = 200;
const MAX_TEXT_LENGTH = 2500;

export async function sendResendEmail(args, config, fetchImpl = fetch) {
  const to = typeof args.to === 'string' ? args.to.trim() : '';
  const subject = typeof args.subject === 'string' ? args.subject.trim() : '';
  const text = typeof args.text === 'string' ? args.text : '';
  const from = typeof config.resendFromEmail === 'string' ? config.resendFromEmail.trim() : '';

  if (!config.resendApiKey) return { error: 'Ajoutez la clé API Resend dans les paramètres.' };
  if (!EMAIL_PATTERN.test(from)) return { error: 'Configurez une adresse expéditrice Resend valide et vérifiée.' };
  if (!EMAIL_PATTERN.test(to)) return { error: 'Adresse destinataire invalide.' };
  if (!subject || subject.length > MAX_SUBJECT_LENGTH) {
    return { error: `L’objet doit contenir de 1 à ${MAX_SUBJECT_LENGTH} caractères.` };
  }
  if (/[\r\n]/.test(subject)) return { error: 'L’objet ne peut pas contenir de retour à la ligne.' };
  if (!text.trim() || text.length > MAX_TEXT_LENGTH) {
    return { error: `Le message doit contenir de 1 à ${MAX_TEXT_LENGTH} caractères.` };
  }

  let response;
  try {
    response = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to: [to], subject, text }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    return { error: `Resend est indisponible : ${error.message}` };
  }

  let result;
  try {
    result = await response.json();
  } catch {
    if (response.ok) return { error: 'Réponse Resend invalide; l’envoi n’a pas pu être vérifié.' };
    result = {};
  }
  const responseData = result && typeof result === 'object' ? result : {};
  if (!response.ok) {
    return { error: `Resend a refusé l’envoi (HTTP ${response.status}) : ${responseData.message || responseData.name || 'erreur du fournisseur'}.` };
  }
  if (typeof responseData.id !== 'string' || !responseData.id) {
    return { error: 'Resend n’a pas fourni de confirmation d’envoi.' };
  }
  return { sent: true, id: responseData.id };
}
