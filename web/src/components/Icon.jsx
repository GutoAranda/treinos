/**
 * Ícones do Aranda, estilo de linha arredondada: grade de 24, traço fino, pontas e cantos arredondados.
 * A cor vem do texto (currentColor); passe `tone` para usar a cor de um pilar (treino, mente, rotina, done).
 */
const PATHS = {
  hoje: <><path d="M3 18h18" /><path d="M7 18a5 5 0 0 1 10 0" /><path d="M12 7v2.5M5.8 10.8l1.6 1.6M18.2 10.8l-1.6 1.6" /></>,
  treino: <><rect x="4.5" y="7" width="3.5" height="10" rx="1.2" /><rect x="16" y="7" width="3.5" height="10" rx="1.2" /><path d="M2.5 10v4M21.5 10v4M8 12h8" /></>,
  mente: <><path d="M14.5 20v-3h2a1.6 1.6 0 0 0 1.6-1.6v-2.3l1.5-.6-1.6-3C17.4 6.3 15.1 4 12 4 8.1 4 5 7 5 10.8c0 2.3 1.1 4 2.6 5.1V20" /><path d="M8.6 11.2q1.4-1.6 2.8 0t2.8 0" /></>,
  rotina: <><rect x="4" y="5" width="16" height="15" rx="2.5" /><path d="M4 9.5h16M8.5 3v4M15.5 3v4M9 14.5l2 2 4-4" /></>,
  pendencias: <><path d="M10 7h10M10 12h10M10 17h10" /><path d="M3.5 7l1.3 1.3L7 6M3.5 12l1.3 1.3L7 11" /><circle cx="5" cy="17" r="1.4" /></>,
  meds: <><rect x="3" y="8.5" width="18" height="7" rx="3.5" transform="rotate(-40 12 12)" /><path d="M9.3 8.8l5.4 6.4" /></>,
  habitos: <><circle cx="12" cy="12" r="8.5" /><path d="M8.3 12.2l2.6 2.6 4.8-5" /></>,
  diario: <><rect x="5" y="3.5" width="14" height="17" rx="2" /><path d="M8.5 3.5v17M11.5 8.5h4.5M11.5 12h4.5" /></>,
  sono: <><path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" /><path d="M15 4h3l-3 3.5h3" /></>,
  aviso: <><path d="M12 4l9 16H3z" /><path d="M12 10v4.5M12 17.5v.01" /></>,
  evolucao: <><path d="M3 20h18" /><path d="M3 16c3 0 3.5-4 6.5-4s3 2 6 2 2.5-7 5.5-7" /></>,
  adicionar: <path d="M12 5v14M5 12h14" />,
  editar: <><path d="M4 20l4.2-1L19 8.2 15.8 5 5 15.8z" /><path d="M13.6 7.2l3.2 3.2" /></>,
  excluir: <path d="M4.5 7h15M10 4h4M6.5 7l.9 13h9.2l.9-13M10 11v5M14 11v5" />,
  voltar: <path d="M15 5l-7 7 7 7" />,
  avancar: <path d="M9 5l7 7-7 7" />,
  fechar: <path d="M6 6l12 12M18 6L6 18" />,
  concluir: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  iniciar: <path d="M8 5.5v13l10.5-6.5z" />,
  cronometro: <><circle cx="12" cy="13.5" r="7" /><path d="M12 13.5V10M10 3h4M12 3v3.5" /></>,
  substituir: <path d="M5 8h13l-3.5-3.5M19 16H6l3.5 3.5" />,
  notificacoes: <><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>,
  ajustes: <><path d="M4 7h8.5M16.5 7H20M4 17h3.5M11.5 17H20" /><circle cx="14.5" cy="7" r="2" /><circle cx="9.5" cy="17" r="2" /></>,
  busca: <><circle cx="10.5" cy="10.5" r="6" /><path d="M15 15l5 5" /></>,
};

export default function Icon({ name, size = 20, tone = null, className = '', label = null }) {
  return (
    <svg className={`ico ${className}`} viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" style={tone ? { color: `var(--${tone})` } : undefined}
      role={label ? 'img' : undefined} aria-label={label ?? undefined} aria-hidden={label ? undefined : 'true'} focusable="false">
      {PATHS[name]}
    </svg>
  );
}
