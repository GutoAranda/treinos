// Modelos de rotina prontos. Só usam exercícios da biblioteca padrão do app (pelos nomes).
// Cada exercício: [nome, séries, repetições, descanso em segundos].
const day = (name, list) => ({ name, exercises: list.map(([exercise, target_sets, target_reps, rest_seconds]) => ({ exercise, target_sets, target_reps, rest_seconds })) });

export const TEMPLATES = [
  {
    id: 'iniciante-2x', name: 'Iniciante · corpo inteiro 2x', days: [1, 4],
    about: 'Dois treinos iguais em estrutura, cobrindo o corpo todo. Para quem está começando ou voltando.',
    routines: [
      day('Corpo inteiro A', [['Leg press', 3, '10-12', 120], ['Supino reto com halteres', 3, '10-12', 120], ['Puxada frontal', 3, '10-12', 120], ['Desenvolvimento com halteres', 2, '10-12', 90], ['Mesa flexora', 2, '12-15', 90], ['Prancha', 3, '30-45 s', 60]]),
      day('Corpo inteiro B', [['Agachamento livre', 3, '8-10', 150], ['Remada baixa', 3, '10-12', 120], ['Supino inclinado com halteres', 3, '10-12', 120], ['Elevação lateral', 2, '12-15', 60], ['Cadeira extensora', 2, '12-15', 90], ['Abdominal supra', 3, '12-15', 60]]),
    ],
  },
  {
    id: 'full-body-3x', name: 'Corpo inteiro 3x', days: [1, 3, 5],
    about: 'Três treinos na semana, cada músculo estimulado três vezes. Bom equilíbrio entre resultado e tempo.',
    routines: [
      day('Corpo inteiro A', [['Agachamento livre', 4, '6-8', 180], ['Supino reto', 4, '6-8', 180], ['Remada curvada', 3, '8-10', 150], ['Elevação lateral', 3, '12-15', 60], ['Rosca direta', 2, '10-12', 90], ['Tríceps pulley', 2, '10-12', 90]]),
      day('Corpo inteiro B', [['Stiff', 3, '8-10', 150], ['Desenvolvimento militar', 3, '6-8', 150], ['Puxada frontal', 3, '8-12', 120], ['Leg press', 3, '10-12', 120], ['Face pull', 3, '12-15', 60], ['Abdominal no cabo', 3, '10-15', 60]]),
      day('Corpo inteiro C', [['Agachamento búlgaro', 3, '8-12', 120], ['Supino inclinado com halteres', 3, '8-12', 120], ['Remada baixa', 3, '8-12', 120], ['Mesa flexora', 3, '10-15', 90], ['Rosca martelo', 2, '10-12', 90], ['Tríceps corda', 2, '10-12', 90]]),
    ],
  },
  {
    id: 'upper-lower-4x', name: 'Superior e inferior 4x', days: [1, 2, 4, 5],
    about: 'Quatro treinos: dois de membros superiores e dois de inferiores. Mais volume por músculo, sessões de cerca de uma hora.',
    routines: [
      day('Superior A', [['Supino reto', 4, '6-8', 180], ['Remada curvada', 4, '6-8', 150], ['Desenvolvimento com halteres', 3, '8-12', 120], ['Puxada frontal', 3, '8-12', 120], ['Elevação lateral', 3, '12-15', 60], ['Tríceps testa', 3, '10-12', 90], ['Rosca direta', 3, '10-12', 90]]),
      day('Inferior A', [['Agachamento livre', 4, '6-8', 180], ['Stiff', 3, '8-10', 150], ['Leg press', 3, '10-12', 120], ['Mesa flexora', 3, '10-15', 90], ['Panturrilha em pé', 4, '10-15', 60], ['Abdominal no cabo', 3, '10-15', 60]]),
      day('Superior B', [['Supino inclinado com halteres', 4, '8-12', 120], ['Barra fixa', 4, '6-10', 150], ['Remada baixa', 3, '8-12', 120], ['Peck deck', 3, '12-15', 90], ['Face pull', 3, '12-15', 60], ['Tríceps corda', 3, '10-15', 90], ['Rosca martelo', 3, '10-15', 90]]),
      day('Inferior B', [['Levantamento terra', 3, '5-6', 180], ['Agachamento búlgaro', 3, '8-12', 120], ['Cadeira extensora', 3, '12-15', 90], ['Cadeira flexora', 3, '12-15', 90], ['Elevação pélvica', 3, '8-12', 120], ['Panturrilha sentado', 4, '12-20', 60]]),
    ],
  },
  {
    id: 'ppl-3x', name: 'Empurrar, puxar, pernas 3x', days: [1, 3, 5],
    about: 'Um treino para empurrar (peito, ombros, tríceps), um para puxar (costas, bíceps) e um para pernas. Dá para repetir a sequência e treinar seis vezes.',
    routines: [
      day('Empurrar', [['Supino reto', 4, '6-8', 180], ['Desenvolvimento com halteres', 3, '8-12', 120], ['Supino inclinado com halteres', 3, '8-12', 120], ['Elevação lateral', 4, '12-15', 60], ['Tríceps pulley', 3, '10-12', 90], ['Tríceps francês', 3, '10-15', 90]]),
      day('Puxar', [['Barra fixa', 4, '6-10', 150], ['Remada curvada', 4, '6-8', 150], ['Puxada com triângulo', 3, '8-12', 120], ['Face pull', 3, '12-15', 60], ['Rosca direta', 3, '8-12', 90], ['Rosca martelo', 3, '10-15', 90]]),
      day('Pernas', [['Agachamento livre', 4, '6-8', 180], ['Stiff', 3, '8-10', 150], ['Leg press', 3, '10-12', 120], ['Mesa flexora', 3, '10-15', 90], ['Cadeira extensora', 3, '12-15', 90], ['Panturrilha em pé', 4, '10-15', 60], ['Elevação de pernas na barra', 3, '10-15', 60]]),
    ],
  },
];
