import type { ReactNode } from "react";
import "./ListGroup.css";

type ListGroupProps = {
  title?: string;
  footer?: string;
  children: ReactNode;
  className?: string;
};

export function ListGroup({ title, footer, children, className }: ListGroupProps) {
  return (
    <div className={`ui-list-group-wrap${className ? ` ${className}` : ""}`}>
      {title ? <p className="ui-list-group__title">{title}</p> : null}
      <div className="ui-list-group">{children}</div>
      {footer ? <p className="ui-list-group__footer">{footer}</p> : null}
    </div>
  );
}