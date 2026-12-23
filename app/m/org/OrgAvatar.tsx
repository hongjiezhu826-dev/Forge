export function OrgAvatar({ id, name }: { id: string; name: string }) {
  const tone = Array.from(id).reduce((value, char) => value + char.codePointAt(0)!, 0) % 6;
  return <span aria-hidden="true" className="m-org-avatar" style={{ backgroundColor: `var(--avatar-${tone})` }}>{name.slice(-2)}</span>;
}
