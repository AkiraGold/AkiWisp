import FenceFrame from "./FenceFrame";
import { sanitizeSvg } from "./sanitizeSvg";

export default function SvgPreview({ source }) {
  let html = "";
  let error = null;
  try {
    html = sanitizeSvg(source);
  } catch (err) {
    error = err?.message || "Failed to render SVG";
  }

  return (
    <FenceFrame language="svg" source={source} error={error}>
      <div
        className="rich-fence__svg"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </FenceFrame>
  );
}
