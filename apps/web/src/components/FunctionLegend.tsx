import { faceStyle, type FunctionFaces } from "../lib/functionFaces";

/** How tonic and dominant chords are set, shown in the typefaces themselves. */
export function FunctionLegend({ faces }: { faces: FunctionFaces }) {
  return (
    <div className="fn-legend" aria-label="How chord symbols are set">
      <b><span style={faceStyle(faces.tonic)}>tonic</span></b>
      <b><span style={faceStyle(faces.dominant)}>dominant</span></b>
      <b>the rest</b>
    </div>
  );
}
