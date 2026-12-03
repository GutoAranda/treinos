import { TodosToday } from '../components/Todos.jsx';

/** Tarefas em lista. A outra visão do mesmo conteúdo é a Agenda (aba ao lado). */
export default function Todos() {
  return (
    <div className="stack" style={{ maxWidth: 640 }}>
      <h1>Tarefas</h1>
      <TodosToday page />
    </div>
  );
}
