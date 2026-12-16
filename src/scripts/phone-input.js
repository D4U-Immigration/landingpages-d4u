/* ==========================================================================
   Campo de telefone/WhatsApp com seletor de país (bandeira + DDI) e máscara do número.
   Biblioteca intl-tel-input (npm, sem CDN). Formata enquanto digita e valida pelo país
   escolhido (utils carregado sob demanda). Brasil pré-selecionado; Brasil, EUA e Portugal no topo.

   Uso: import { setupPhone } from './phone-input.js'; const phone = await setupPhone(input);
        phone.isValid() → true/false (null se a validação ainda não carregou)
        phone.e164()    → "+5511912345678"
   ========================================================================== */
import intlTelInput from 'intl-tel-input';
import 'intl-tel-input/styles';
import pt from 'intl-tel-input/locale/pt';

export function setupPhone(input) {
  const iti = intlTelInput(input, {
    initialCountry: 'br',
    countryOrder: ['br', 'us', 'pt'],
    separateDialCode: true,
    formatAsYouType: true,
    strictMode: true,
    placeholderNumberPolicy: 'AGGRESSIVE', // exemplo do país escolhido (sem repetir o DDI)
    uiTranslations: pt, // textos da lista (busca, rótulos) em português
    countryNameLocale: 'pt-BR', // nomes dos países em português
    loadUtils: () => import('intl-tel-input/utils'),
  });
  return {
    iti,
    isValid: () => iti.isValidNumber(),
    e164: () => iti.getNumber() || input.value.trim(),
  };
}
