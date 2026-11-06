import type { ReactNode } from "react";

/**
 * Details beside a receipt (plan 0079): `children` on the left, `aside` on the right, with the same space above and below. The columns stack, details first, when two no longer fit,
 * so this depends on the room it has and not on the window. With no `aside`, the details take the whole width.
 */
export function DetailColumns({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="detail-columns">
      <div className="detail-columns__main">{children}</div>
      {aside && <div className="detail-columns__aside">{aside}</div>}
    </div>
  );
}
