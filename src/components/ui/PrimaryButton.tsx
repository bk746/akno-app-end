import type { ButtonHTMLAttributes, ReactNode } from "react";
import "./PrimaryButton.css";

type PrimaryButtonProps = {
  variant?: "filled" | "plain";
  loading?: boolean;
  destructive?: boolean;
  children: ReactNode;
} & Pick<ButtonHTMLAttributes<HTMLButtonElement>, "disabled" | "onClick" | "type" | "className">;

export function PrimaryButton({
  variant = "filled",
  loading,
  destructive,
  disabled,
  children,
  className,
  ...rest
}: PrimaryButtonProps) {
  return (
    <button
      {...rest}
      type={rest.type ?? "button"}
      disabled={disabled || loading}
      className={[
        "ui-primary-button",
        variant === "plain" ? "ui-primary-button--plain" : "",
        destructive ? "ui-primary-button--destructive" : "",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {loading ? <span className="ui-primary-button__spinner" aria-hidden /> : children}
    </button>
  );
}