/** A line of text in which the Y of every "dYna" has the orange of the logo. */
export default function DynaWords({ children }: { children: string }) {
  return children.split("dYna").map((part, index) => (
    <span key={index}>
      {index > 0 && (
        <>
          d<span className="text-logo">Y</span>na
        </>
      )}
      {part}
    </span>
  ));
}
