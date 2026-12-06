import type { ReactNode } from "react";
import { panel, row } from "./styles";

export function Card({
  title,
  extra,
  children,
  className = "",
}: {
  title: string;
  extra?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={panel + " " + className}>
      <header className={row + " mb-3"}>
        <h3 className="text-xl font-bold">{title}</h3>
        {extra}
      </header>
      {children}
    </section>
  );
}
