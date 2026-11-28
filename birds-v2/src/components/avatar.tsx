import { MediaImage } from "@/components/media-image";

const SIZES = { sm: "size-8 text-xs", md: "size-10 text-sm", lg: "size-12 text-base" } as const;
const PIXELS = { sm: 32, md: 40, lg: 48 } as const;

const initials = (name: string) =>
  name
    .split(/[\s_-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** A stable hue per player, so a face without a photo is still recognisable down the feed. */
function hue(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) % 360;
  return h;
}

/** A player's picture, or their initials on their own tint. Decorative: the name is always next to it. */
export function Avatar({ name, image, size = "md" }: { name: string; image: string | null; size?: keyof typeof SIZES }) {
  if (image) {
    return <MediaImage src={image} alt="" width={PIXELS[size]} height={PIXELS[size]} className={`${SIZES[size]} shrink-0 rounded-full object-cover`} />;
  }
  return (
    <span
      aria-hidden
      style={{ "--avatar-hue": hue(name) } as React.CSSProperties}
      className={`avatar-tint ${SIZES[size]} flex shrink-0 items-center justify-center rounded-full font-semibold`}
    >
      {initials(name)}
    </span>
  );
}
