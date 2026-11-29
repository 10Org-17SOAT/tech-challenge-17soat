import { ConfigService } from '@nestjs/config';
import { IssueQuotationUseCase } from '../../quotations/application/issue-quotation.usecase';
import { SendQuotationApprovalEmailUseCase } from '../../quotations/application/send-quotation-approval-email.usecase';
import { PartUnavailableForQuotationError } from '../../quotations/domain/errors/part-unavailable-for-quotation.error';
import { InMemoryPartCatalog } from '../../quotations/__test__/in-memory-part-catalog';
import { InMemoryQuotationRepository } from '../../quotations/__test__/in-memory-quotation.repository';
import { HtmlQuotationEmailComposer } from '../../quotations/infrastructure/email/html-quotation-email-composer';
import {
  makeRecipient,
  InMemoryOrderRecipientQuery,
} from '../../notifications/__test__/in-memory-order-recipient.query';
import { RecordingEmailSender } from '../../notifications/__test__/recording-email.sender';
import { InvalidServiceOrderTransitionError } from '../../service-orders/domain/errors/invalid-service-order-transition.error';
import { ServiceOrderNotFoundError } from '../../service-orders/domain/errors/service-order-not-found.error';
import { ServiceOrder } from '../../service-orders/domain/service-order.entity';
import { InMemoryServiceOrderRepository } from '../../service-orders/__test__/in-memory-service-order.repository';
import { Service } from '../../services/domain/service.entity';
import { InMemoryServiceRepository } from '../../services/__test__/in-memory-service.repository';
import { InvalidDiagnosisError } from '../domain/errors/invalid-diagnosis.error';
import { InMemoryDiagnosisRepository } from '../__test__/in-memory-diagnosis.repository';
import { CompleteDiagnosisUseCase } from './complete-diagnosis.usecase';

// Orders always reference a vehicle; which one is irrelevant here.
const VEHICLE_ID = '9f1d3c40-5f0e-4a1e-9a1b-6c2d7e8f0a11';
const OPENED_BY_ID = '3a6e9f2b-1c4d-4e5a-8f6b-2d9c0e1f3a5b';
const OPENED_BY_NAME = 'Consultant Fixture';

const oilId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

describe('CompleteDiagnosisUseCase', () => {
  let diagnoses: InMemoryDiagnosisRepository;
  let orders: InMemoryServiceOrderRepository;
  let services: InMemoryServiceRepository;
  let quotations: InMemoryQuotationRepository;
  let parts: InMemoryPartCatalog;
  let recipients: InMemoryOrderRecipientQuery;
  let emails: RecordingEmailSender;
  let useCase: CompleteDiagnosisUseCase;
  let service: Service;

  beforeEach(async () => {
    diagnoses = new InMemoryDiagnosisRepository();
    orders = new InMemoryServiceOrderRepository();
    services = new InMemoryServiceRepository();
    quotations = new InMemoryQuotationRepository();
    parts = new InMemoryPartCatalog();
    parts.add({ id: oilId, name: 'Oleo 5W30', priceInCents: 4500 });

    recipients = new InMemoryOrderRecipientQuery();
    emails = new RecordingEmailSender();

    useCase = new CompleteDiagnosisUseCase(
      diagnoses,
      orders,
      new IssueQuotationUseCase(quotations, orders, services, parts),
      new SendQuotationApprovalEmailUseCase(
        quotations,
        recipients,
        emails,
        new HtmlQuotationEmailComposer(),
        new ConfigService({ APP_BASE_URL: 'https://oficina.example.com' }),
      ),
    );

    service = Service.create({
      name: 'Troca de oleo',
      category: 'mechanical',
      laborPriceInCents: 9990,
    });
    await services.save(service);
    await services.replaceSupplies(service.id, [
      { supplyId: oilId, quantity: 4 },
    ]);
  });

  const givenOrderInDiagnosis = async (): Promise<ServiceOrder> => {
    const order = ServiceOrder.create({
      vehicleId: VEHICLE_ID,
      openedById: OPENED_BY_ID,
      openedByName: OPENED_BY_NAME,
    });
    order.transitionTo('in_diagnosis');
    await orders.save(order);
    recipients.set(order.id, makeRecipient());
    return order;
  };

  it('records the diagnosis, the scope and the quotation, then advances the order', async () => {
    const order = await givenOrderInDiagnosis();

    const { diagnosis, quotation } = await useCase.execute({
      serviceOrderId: order.id,
      findings: 'Pastilhas gastas',
      serviceItems: [{ serviceId: service.id, quantity: 1 }],
    });

    expect(diagnosis.findings).toBe('Pastilhas gastas');
    expect(quotation.totalInCents).toBe(9990 + 4500 * 4);
    expect(await orders.findItems(order.id)).toHaveLength(1);
    expect(orders.orders.get(order.id)!.status).toBe('awaiting_approval');
  });

  // The whole point of generating the quotation here: the order never sits in
  // awaiting_approval with nothing for the customer to approve.
  it('always leaves awaiting_approval with a quotation attached', async () => {
    const order = await givenOrderInDiagnosis();

    await useCase.execute({
      serviceOrderId: order.id,
      findings: 'Pastilhas gastas',
      serviceItems: [{ serviceId: service.id, quantity: 1 }],
    });

    expect(orders.orders.get(order.id)!.status).toBe('awaiting_approval');
    expect(await quotations.findByServiceOrderId(order.id)).not.toBeNull();
  });

  it('does not advance the order when pricing fails', async () => {
    const order = await givenOrderInDiagnosis();
    await services.replaceSupplies(service.id, [
      { supplyId: 'cccccccc-cccc-cccc-cccc-cccccccccccc', quantity: 1 },
    ]);
    // The status is written last, so a pricing failure must never reach it.
    // Asserted on the write because the in-memory repository is an identity
    // map: the entity is mutated before pricing and the fake would show it.
    const saveOrder = jest.spyOn(orders, 'save');

    await expect(
      useCase.execute({
        serviceOrderId: order.id,
        findings: 'Pastilhas gastas',
        serviceItems: [{ serviceId: service.id, quantity: 1 }],
      }),
    ).rejects.toThrow(PartUnavailableForQuotationError);

    expect(saveOrder).not.toHaveBeenCalled();
    expect(await quotations.findByServiceOrderId(order.id)).toBeNull();
  });

  it('rejects blank findings before writing anything', async () => {
    const order = await givenOrderInDiagnosis();
    const saveDiagnosis = jest.spyOn(diagnoses, 'save');

    await expect(
      useCase.execute({
        serviceOrderId: order.id,
        findings: '   ',
        serviceItems: [{ serviceId: service.id, quantity: 1 }],
      }),
    ).rejects.toThrow(InvalidDiagnosisError);

    expect(saveDiagnosis).not.toHaveBeenCalled();
    expect(orders.orders.get(order.id)!.status).toBe('in_diagnosis');
  });

  it('refuses when the order is not in diagnosis', async () => {
    const order = ServiceOrder.create({
      vehicleId: VEHICLE_ID,
      openedById: OPENED_BY_ID,
      openedByName: OPENED_BY_NAME,
    });
    await orders.save(order);
    const saveDiagnosis = jest.spyOn(diagnoses, 'save');

    await expect(
      useCase.execute({
        serviceOrderId: order.id,
        findings: 'Pastilhas gastas',
        serviceItems: [{ serviceId: service.id, quantity: 1 }],
      }),
    ).rejects.toThrow(InvalidServiceOrderTransitionError);

    expect(saveDiagnosis).not.toHaveBeenCalled();
  });

  it('emails the quotation to the customer with a working decision link', async () => {
    const order = await givenOrderInDiagnosis();

    const { quotation } = await useCase.execute({
      serviceOrderId: order.id,
      findings: 'Pastilhas gastas',
      serviceItems: [{ serviceId: service.id, quantity: 1 }],
    });

    expect(emails.messages).toHaveLength(1);
    expect(emails.lastMessage!.to).toBe('ana@example.com');
    expect(emails.lastMessage!.html).toContain('ABC-1234');
    expect(emails.lastMessage!.html).toContain(
      'https://oficina.example.com/quotations/decision?token=',
    );
    // The raw token exists only in the message; the quotation keeps its hash.
    expect(quotation.approvalTokenHash).not.toBeNull();
    expect(emails.tokenFromLastLink()).not.toBeNull();
  });

  // Sending reloads the quotation, so the instance issued a moment earlier is
  // stale by the time it is returned. Asserting on a re-read would hide that.
  it('returns a quotation that already reflects the send', async () => {
    const order = await givenOrderInDiagnosis();

    const { quotation } = await useCase.execute({
      serviceOrderId: order.id,
      findings: 'Pastilhas gastas',
      serviceItems: [{ serviceId: service.id, quantity: 1 }],
    });

    expect(quotation.approvalEmailSentAt).not.toBeNull();
  });

  // The diagnosis is complete and correct whether or not a mail provider
  // answered. Failing here would 500 on work that succeeded, and the retry
  // would then die on awaiting_approval -> awaiting_approval.
  it('completes the diagnosis even when sending the email fails', async () => {
    const order = await givenOrderInDiagnosis();
    emails.failure = new Error('Brevo is down');

    const { quotation } = await useCase.execute({
      serviceOrderId: order.id,
      findings: 'Pastilhas gastas',
      serviceItems: [{ serviceId: service.id, quantity: 1 }],
    });

    expect(orders.orders.get(order.id)!.status).toBe('awaiting_approval');
    expect(await quotations.findByServiceOrderId(order.id)).not.toBeNull();
    // Null is how the swallowed failure stays visible and recoverable through
    // POST /quotations/:id/send-approval-email.
    expect(quotation.approvalEmailSentAt).toBeNull();
  });

  it('completes the diagnosis even when the customer cannot be reached', async () => {
    const order = await givenOrderInDiagnosis();
    recipients.set(order.id, undefined as never);

    await expect(
      useCase.execute({
        serviceOrderId: order.id,
        findings: 'Pastilhas gastas',
        serviceItems: [{ serviceId: service.id, quantity: 1 }],
      }),
    ).resolves.toBeDefined();

    expect(orders.orders.get(order.id)!.status).toBe('awaiting_approval');
    expect(emails.messages).toHaveLength(0);
  });

  it('throws for an unknown order', async () => {
    await expect(
      useCase.execute({
        serviceOrderId: '99999999-9999-9999-9999-999999999999',
        findings: 'Pastilhas gastas',
        serviceItems: [{ serviceId: service.id, quantity: 1 }],
      }),
    ).rejects.toThrow(ServiceOrderNotFoundError);
  });
});
