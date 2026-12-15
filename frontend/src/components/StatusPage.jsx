import React from "react";
import { Link } from "react-router-dom";
import { Icon } from "./Icon";

/**
 * One layout for every system, error and result page.
 * tone: success | danger | warning | info | neutral
 * actions: [{ label, to | href | onClick, primary, icon }]
 */
export function StatusPage({ tone = "neutral", icon = "info", code, title, children, actions = [], meta }) {
  return (
    <section className="status-page">
      <div className={`status-card tone-${tone}`}>
        <div className="status-card-band" />
        <div className="status-card-body">
          <div className="status-icon"><Icon name={icon} /></div>
          {code && <p className="status-code">{code}</p>}
          <h1>{title}</h1>
          {children && <div className="status-message">{children}</div>}
          {actions.length > 0 && (
            <div className="status-actions">
              {actions.map(action => <Action key={action.label} {...action} />)}
            </div>
          )}
          {meta && <div className="status-meta">{meta}</div>}
        </div>
      </div>
    </section>
  );
}

export function Action({ label, to, href, onClick, primary, icon }) {
  const className = `btn ${primary ? "btn-primary" : "btn-outline"}`;
  const content = <>{icon && <Icon name={icon} />}{label}</>;
  if (to) return <Link className={className} to={to}>{content}</Link>;
  if (href) return <a className={className} href={href}>{content}</a>;
  return <button type="button" className={className} onClick={onClick}>{content}</button>;
}

export const SUPPORT_EMAIL = "support.epay@jntugv.edu.in";
