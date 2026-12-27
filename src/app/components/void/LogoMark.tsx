/** Stands in for the photo when a memory has none. */
export default function LogoMark({ size = 40 }: { size?: number }) {
  return (
    <span className="absolute inset-0 flex items-center justify-center">
      <img src="/logo-light.png" alt="" style={{ width: size, height: size }} className="opacity-45" />
    </span>
  );
}
