/* ==========================================================================
   LP Ebook Aviação — envio dos forms próprios da página para formulários do HubSpot.

   Antes (WordPress): api/hubspot.php fazia upsert do contato pela API do CRM com token privado.
   Aqui o site é estático, então os dados vão pela Forms API pública do HubSpot (sem token):
     POST https://api.hsforms.com/submissions/v3/integration/submit/{portalId}/{formId}

   Fluxo (decisão do usuário, 2026-12-16):
     1) Form da LP (nome, e-mail, WhatsApp, área, consentimento) → guarda os dados e vai ao obrigado.
     2) Obrigado: PDF liberado + perguntas que faltam do Formulário V3.
        - Completou        → Formulário V3 (qualificação), com todas as respostas.
        - "Agora não" ou saiu da página sem completar → Fale conosco, só com os dados da etapa 1.
   Campos e valores conferidos na definição pública dos dois forms (16/12/2026). Campo que não existe
   no form do HubSpot faz o envio ser recusado: só enviar os listados aqui.
   ========================================================================== */

/* Consentimento de comunicação: mesma caixa (tipo 277512305) nos dois forms; texto do Fale conosco */
const CONSENT_SUBSCRIPTION_ID = 277512305;
export const CONSENT_TEXT = 'Concordo em receber comunicações da D4U Immigration e autorizo o armazenamento e o tratamento dos meus dados pessoais, conforme a Política de Privacidade.';

/* Área marcada na etapa 1 → campos do V3 que NÃO aparecem no popup (pedido do usuário, 2026-12-16:
   menos atrito; a pessoa já disse a área). Licença: quem atua em profissão que exige licença
   (piloto, mecânico A&P) entra como "exige e possui". */
const AREAS = {
  piloto: { label: 'Piloto', jobtitle: 'Piloto', field: 'Aviação', license: 'Yes', hasLicense: 'Yes' },
  mecanico: { label: 'Mecânico A&P', jobtitle: 'Mecânico de aeronaves (A&P)', field: 'Aviação', license: 'Yes', hasLicense: 'Yes' },
  engenheiro: { label: 'Engenheiro', jobtitle: 'Engenheiro', field: 'Engenharia', license: 'Not Applicable', hasLicense: '' },
  outro: { label: 'Outra área', jobtitle: 'Profissional de aviação (outra área)', field: 'Aviação', license: 'Not Applicable', hasLicense: '' },
};

/** Dados da área (rótulo e campos do V3 preenchidos automaticamente) */
export const prefillFor = (area) => AREAS[area] || AREAS.outro;

const TRACKING_PARAMS = [
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
  'pm_creative', 'pm_platform', 'pm_campaign', 'pm_adset', 'gclid', 'fbclid',
];

export function captureTracking() {
  const params = new URLSearchParams(window.location.search);
  const out = {};
  TRACKING_PARAMS.forEach((key) => { const v = params.get(key); if (v) out[key] = v; });
  return out;
}

/* "+55 (11) 91234-5678" → "+5511912345678" */
const toE164 = (raw) => { const d = (raw || '').replace(/[^\d]/g, ''); return d ? `+${d}` : ''; };

const splitName = (full) => {
  const parts = (full || '').trim().split(/\s+/);
  return { firstname: parts[0] || '', lastname: parts.length > 1 ? parts.slice(1).join(' ') : '' };
};

const hutk = () => (document.cookie.match(/(?:^|;\s*)hubspotutk=([^;]+)/) || [])[1];

/* Etapa 1 sem a segunda: Fale conosco (479eb867). Campos obrigatórios dele: nome, sobrenome, e-mail,
   telefone e "Conte um pouco da sua história e do seu objetivo" (preenchido com o que a pessoa respondeu). */
export function contactProperties(lead) {
  const name = splitName(lead.nome);
  return {
    firstname: name.firstname,
    lastname: name.lastname,
    email: lead.email,
    phone: toE164(lead.whatsapp),
    d4u_user_website_history: `Download do ebook Aviação nos EUA. Área: ${prefillFor(lead.area).label}.`,
    d4u_chosen_language: 'br',
    d4u_tofu: 'false', // valor padrão do campo oculto no form
    ...(lead.tracking || {}),
  };
}

/* Segunda etapa completa: Formulário V3 (1e806988). `answers` = campos do form do obrigado (nomes = IDs do V3). */
export function v3Properties(lead, answers) {
  const name = splitName(lead.nome);
  const area = prefillFor(lead.area);
  return {
    firstname: name.firstname,
    lastname: name.lastname,
    email: lead.email,
    mobilephone: toE164(lead.whatsapp),
    // Preenchidos pela área da etapa 1 (não aparecem no popup)
    jobtitle: area.jobtitle,
    field_of_study: area.field,
    d4u_immigration_form_specialization_field: area.field,
    d4u_does_your_profession_require_licenses_or_certifications: area.license,
    do_you_have_this_license_or_certification: area.hasLicense,
    ...answers,
    enviou_formulario_de_qualificacao__cv_substitute_: 'true',
    d4u_contact_type_of_qualification_form: 'Qualification Form V3',
    d4u_chosen_language: 'br',
    ...(lead.tracking || {}),
  };
}

/** Envia ao formulário do HubSpot. Resolve true/false; nunca lança (não bloqueia o visitante). */
export async function submitToHubSpot({ portalId, formId, properties, consent, pageUri }) {
  if (!formId) { console.warn('[aviacao] formulário do HubSpot não configurado'); return false; }
  const fields = [];
  Object.entries(properties).forEach(([name, value]) => {
    if (value === '' || value === null || value === undefined) return;
    // campo de múltipla escolha (checkbox): o HubSpot recebe os valores separados por ";"
    fields.push({ objectTypeId: '0-1', name, value: Array.isArray(value) ? value.join(';') : String(value) });
  });
  const body = {
    fields,
    context: { pageUri: pageUri || window.location.href, pageName: document.title, ...(hutk() ? { hutk: hutk() } : {}) },
  };
  if (consent) {
    body.legalConsentOptions = {
      consent: {
        consentToProcess: true,
        text: CONSENT_TEXT,
        communications: [{ value: true, subscriptionTypeId: CONSENT_SUBSCRIPTION_ID, text: CONSENT_TEXT }],
      },
    };
  }
  try {
    const res = await fetch(`https://api.hsforms.com/submissions/v3/integration/submit/${portalId}/${formId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
    });
    if (!res.ok) console.error('[aviacao] HubSpot recusou o envio', res.status, await res.text().catch(() => ''));
    return res.ok;
  } catch (err) {
    console.error('[aviacao] Falha ao enviar para o HubSpot', err);
    return false;
  }
}
