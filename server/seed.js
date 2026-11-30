// Biblioteca inicial de exercícios: [nome, grupo muscular, equipamento]
export const EXERCISES = [
  ['Supino reto', 'Peito', 'Barra'],
  ['Supino inclinado', 'Peito', 'Barra'],
  ['Supino reto com halteres', 'Peito', 'Halteres'],
  ['Supino inclinado com halteres', 'Peito', 'Halteres'],
  ['Crucifixo', 'Peito', 'Halteres'],
  ['Crossover', 'Peito', 'Cabo'],
  ['Peck deck', 'Peito', 'Máquina'],
  ['Flexão de braço', 'Peito', 'Peso corporal'],
  ['Paralelas', 'Peito', 'Peso corporal'],

  ['Barra fixa', 'Costas', 'Peso corporal'],
  ['Puxada frontal', 'Costas', 'Cabo'],
  ['Puxada com triângulo', 'Costas', 'Cabo'],
  ['Remada curvada', 'Costas', 'Barra'],
  ['Remada unilateral', 'Costas', 'Halteres'],
  ['Remada baixa', 'Costas', 'Cabo'],
  ['Remada cavalinho', 'Costas', 'Barra'],
  ['Pulldown', 'Costas', 'Cabo'],
  ['Levantamento terra', 'Costas', 'Barra'],

  ['Desenvolvimento militar', 'Ombros', 'Barra'],
  ['Desenvolvimento com halteres', 'Ombros', 'Halteres'],
  ['Elevação lateral', 'Ombros', 'Halteres'],
  ['Elevação lateral no cabo', 'Ombros', 'Cabo'],
  ['Elevação frontal', 'Ombros', 'Halteres'],
  ['Crucifixo inverso', 'Ombros', 'Halteres'],
  ['Face pull', 'Ombros', 'Cabo'],
  ['Encolhimento', 'Ombros', 'Halteres'],

  ['Rosca direta', 'Bíceps', 'Barra'],
  ['Rosca alternada', 'Bíceps', 'Halteres'],
  ['Rosca martelo', 'Bíceps', 'Halteres'],
  ['Rosca scott', 'Bíceps', 'Máquina'],
  ['Rosca no cabo', 'Bíceps', 'Cabo'],
  ['Rosca concentrada', 'Bíceps', 'Halteres'],

  ['Tríceps pulley', 'Tríceps', 'Cabo'],
  ['Tríceps corda', 'Tríceps', 'Cabo'],
  ['Tríceps testa', 'Tríceps', 'Barra'],
  ['Tríceps francês', 'Tríceps', 'Halteres'],
  ['Supino fechado', 'Tríceps', 'Barra'],
  ['Mergulho no banco', 'Tríceps', 'Peso corporal'],

  ['Agachamento livre', 'Pernas', 'Barra'],
  ['Agachamento frontal', 'Pernas', 'Barra'],
  ['Agachamento búlgaro', 'Pernas', 'Halteres'],
  ['Leg press', 'Pernas', 'Máquina'],
  ['Hack machine', 'Pernas', 'Máquina'],
  ['Cadeira extensora', 'Pernas', 'Máquina'],
  ['Mesa flexora', 'Pernas', 'Máquina'],
  ['Cadeira flexora', 'Pernas', 'Máquina'],
  ['Stiff', 'Pernas', 'Barra'],
  ['Afundo', 'Pernas', 'Halteres'],
  ['Cadeira adutora', 'Pernas', 'Máquina'],
  ['Cadeira abdutora', 'Pernas', 'Máquina'],

  ['Elevação pélvica', 'Glúteos', 'Barra'],
  ['Glúteo no cabo', 'Glúteos', 'Cabo'],

  ['Panturrilha em pé', 'Panturrilhas', 'Máquina'],
  ['Panturrilha sentado', 'Panturrilhas', 'Máquina'],
  ['Panturrilha no leg press', 'Panturrilhas', 'Máquina'],

  ['Abdominal supra', 'Abdômen', 'Peso corporal'],
  ['Abdominal infra', 'Abdômen', 'Peso corporal'],
  ['Prancha', 'Abdômen', 'Peso corporal'],
  ['Abdominal no cabo', 'Abdômen', 'Cabo'],
  ['Elevação de pernas na barra', 'Abdômen', 'Peso corporal'],

  ['Esteira', 'Cardio', 'Máquina'],
  ['Bicicleta ergométrica', 'Cardio', 'Máquina'],
  ['Elíptico', 'Cardio', 'Máquina'],
  ['Remo ergométrico', 'Cardio', 'Máquina'],
];

export const MUSCLE_GROUPS = [
  'Peito', 'Costas', 'Ombros', 'Bíceps', 'Tríceps', 'Pernas',
  'Glúteos', 'Panturrilhas', 'Abdômen', 'Cardio', 'Outro',
];

export const EQUIPMENT = ['Barra', 'Halteres', 'Máquina', 'Cabo', 'Peso corporal', 'Outro'];
