import { ServiceOrderStatus } from '../../service-orders/domain/service-order.entity';

export const STATUS_COPY: Record<
  ServiceOrderStatus,
  { label: string; nextStep: string }
> = {
  received: {
    label: 'Recebida',
    nextStep:
      'Recebemos o seu veículo. Em breve um mecânico vai começar o diagnóstico.',
  },
  in_diagnosis: {
    label: 'Em diagnóstico',
    nextStep:
      'Um mecânico está avaliando o veículo. Assim que terminar, você recebe o orçamento por e-mail.',
  },
  awaiting_approval: {
    label: 'Aguardando aprovação',
    nextStep:
      'O orçamento está pronto e o serviço só começa depois da sua aprovação.',
  },
  awaiting_execution: {
    label: 'Aguardando execução',
    nextStep:
      'Orçamento aprovado, obrigado! O serviço entrou na fila e começa assim que um mecânico estiver livre.',
  },
  in_execution: {
    label: 'Em execução',
    nextStep: 'O serviço está sendo feito agora. Avisamos assim que terminar.',
  },
  finished: {
    label: 'Finalizada',
    nextStep:
      'O serviço foi concluído. O veículo é liberado para retirada depois do pagamento.',
  },
  delivered: {
    label: 'Entregue',
    nextStep:
      'Pagamento confirmado e veículo entregue. Obrigado pela preferência!',
  },
};
