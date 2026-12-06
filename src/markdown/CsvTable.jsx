import FenceFrame from "./FenceFrame";
import { parseDelimited } from "./parseCsv";

export default function CsvTable({ source, delimiter = ",", language = "csv" }) {
  let parsed;
  let error = null;
  try {
    parsed = parseDelimited(source, delimiter);
    if (!parsed.rows.length) error = "Empty table";
  } catch (err) {
    error = err?.message || "Failed to parse table";
  }

  const [header, ...body] = parsed?.rows || [];

  return (
    <FenceFrame language={language} source={source} error={error}>
      {header ? (
        <div className="rich-fence__table-wrap">
          <table>
            <thead>
              <tr>
                {header.map((cell, i) => (
                  <th key={`h-${i}`}>{cell}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((row, r) => (
                <tr key={`r-${r}`}>
                  {row.map((cell, c) => (
                    <td key={`c-${r}-${c}`}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {parsed?.truncated ? (
            <div className="rich-fence__meta">Showing first 200 rows</div>
          ) : null}
        </div>
      ) : null}
    </FenceFrame>
  );
}
