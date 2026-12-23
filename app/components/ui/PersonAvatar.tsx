type PersonAvatarProps = {
  name: string;
  size?: "xs" | "sm" | "md" | "lg";
  shape?: "circle" | "square";
  className?: string;
};

export function PersonAvatar({ name, size = "md", shape = "circle", className }: PersonAvatarProps) {
  const trimmedName = name.trim();
  const characters = Array.from(trimmedName);
  const tone = characters.reduce((sum, character) => sum + character.codePointAt(0)!, 0) % 6;
  const showTwoCharacters = (size === "md" || size === "lg") && /^\p{Script=Han}{2,3}$/u.test(trimmedName);
  const firstCharacter = characters[0] ?? "?";
  const initials = showTwoCharacters
    ? characters.slice(-2).join("")
    : firstCharacter.replace(/[a-z]/u, letter => letter.toUpperCase());

  return (
    <span
      className={["ui-person-avatar", className].filter(Boolean).join(" ")}
      data-size={size}
      data-shape={shape}
      data-chars={showTwoCharacters ? 2 : 1}
      data-avatar-tone={tone}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}
