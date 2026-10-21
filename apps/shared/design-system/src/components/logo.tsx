const logo = new URL("../assets/futxperform-logo.webp", import.meta.url).href;
export function Logo({ alt = "FUTXPERFORM", className = "", width = 52 }: { alt?: string; className?: string; width?: number }) {
  return <img src={logo} alt={alt} className={("brand-logo " + className).trim()} width={width} height={width} />;
}
