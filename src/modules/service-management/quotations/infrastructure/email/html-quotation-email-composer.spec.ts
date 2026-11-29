import { makeRecipient } from '../../../notifications/__test__/in-memory-order-recipient.query';
import { Quotation } from '../../domain/quotation.entity';
import { HtmlQuotationEmailComposer } from './html-quotation-email-composer';

describe('HtmlQuotationEmailComposer', () => {
  const composer = new HtmlQuotationEmailComposer();
  const decisionUrl =
    'https://oficina.example.com/quotations/decision?token=abc123';

  function makeQuotation(nameSnapshot = 'Troca de oleo'): Quotation {
    return Quotation.issue({
      serviceOrderId: '9f1d3c40-5f0e-4a1e-9a1b-6c2d7e8f0a11',
      items: [
        {
          kind: 'labor',
          referenceId: '22222222-2222-2222-2222-222222222222',
          nameSnapshot,
          unitPriceInCents: 9990,
          quantity: 1,
        },
        {
          kind: 'part',
          referenceId: '33333333-3333-3333-3333-333333333333',
          nameSnapshot: 'Filtro de oleo',
          unitPriceInCents: 2500,
          quantity: 2,
        },
      ],
    });
  }

  it('names the vehicle in the subject', () => {
    const { subject } = composer.composeEmail({
      quotation: makeQuotation(),
      recipient: makeRecipient(),
      decisionUrl,
    });

    expect(subject).toBe('Orçamento do seu Fiat Uno (ABC-1234)');
  });

  it('lists every item with its kind and subtotal', () => {
    const { html } = composer.composeEmail({
      quotation: makeQuotation(),
      recipient: makeRecipient(),
      decisionUrl,
    });

    expect(html).toContain('Troca de oleo');
    expect(html).toContain('(serviço)');
    expect(html).toContain('Filtro de oleo');
    expect(html).toContain('(peça)');
    expect(html).toContain('50,00');
  });

  it('shows the total', () => {
    const { html } = composer.composeEmail({
      quotation: makeQuotation(),
      recipient: makeRecipient(),
      decisionUrl,
    });

    // 99,90 + 2 × 25,00
    expect(html).toContain('149,90');
  });

  it('offers one button per answer, both pointing at the decision page', () => {
    const { html } = composer.composeEmail({
      quotation: makeQuotation(),
      recipient: makeRecipient(),
      decisionUrl,
    });

    expect(html).toContain(`href="${decisionUrl}&amp;decision=approved"`);
    expect(html).toContain(`href="${decisionUrl}&amp;decision=rejected"`);
    expect(html).toContain('Aprovar orçamento');
    expect(html).toContain('Recusar');
  });

  it('escapes customer- and catalogue-supplied text', () => {
    const { html } = composer.composeEmail({
      quotation: makeQuotation('<script>alert(1)</script>'),
      recipient: makeRecipient({ name: 'Ana <b>Souza</b>' }),
      decisionUrl,
    });

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<b>Souza</b>');
    expect(html).toContain('Ana &lt;b&gt;Souza&lt;/b&gt;');
  });
});
