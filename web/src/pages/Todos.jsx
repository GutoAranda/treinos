import { TodosToday } from '../components/Todos.jsx';

/** Pendências em lista. A outra visão do mesmo conteúdo é a Agenda (aba ao lado). */
export default function Todos() {
  return (
    <div className="stack" style={{ maxWidth: 640 }}>
      <a className="back" href="#/">← Hoje</a>
      <h1>Pendências</h1>
      <TodosToday page />
    </div>
  );
}
