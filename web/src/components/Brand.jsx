import mark from '../assets/aranda-mark.svg';
import markSmall from '../assets/aranda-mark-small.svg';

/**
 * Símbolo do Aranda: hexágono com sol (rotina), labirinto que se acalma (mente) e anilha (corpo).
 * Abaixo de 48 px usa a versão simplificada; acima, a versão completa em gravura.
 */
export function Mark({ size = 32, className = '' }) {
  return <img src={size < 48 ? markSmall : mark} width={size} height={size} alt="" aria-hidden="true" className={className} draggable="false" />;
}
