import sprite from '../../assets/sprite.svg?raw';

/** The original UI's inline SVG icon sprite (static, from our own repo). */
export function Sprite() {
  return <div style={{ display: 'none' }} dangerouslySetInnerHTML={{ __html: sprite }} />;
}

export const Icon = ({ id, className }: { id: string; className?: string }) => (
  <svg className={className} aria-hidden="true">
    <use href={`#${id}`} />
  </svg>
);
