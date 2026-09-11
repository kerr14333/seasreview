import type { Bundle, Coef } from '../../../shared/types';
import { KV } from '../ui';
import { fmt, fmtP } from '../util';

function CoefTable({ rows }: { rows: Coef[] }) {
  if (!rows.length) return <p className="muted">none</p>;
  return (
    <table className="grid">
      <thead>
        <tr>
          <th>term</th>
          <th className="num">estimate</th>
          <th className="num">s.e.</th>
          <th className="num">t</th>
          <th className="num">p</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((c) => (
          <tr key={c.name}>
            <td className="mono">{c.name}</td>
            <td className="num">{fmt(c.est, 4)}</td>
            <td className="num">{fmt(c.se, 4)}</td>
            <td className={`num ${Math.abs(c.t ?? 0) < 1.96 ? 'muted' : ''}`}>{fmt(c.t, 2)}</td>
            <td className="num">{fmtP(c.p)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ModelTab({ b }: { b: Bundle }) {
  const m = b.model;
  const arimaCoefs = m.coef.filter((c) => /^(AR|MA)-/.test(c.name));
  return (
    <div className="cols">
      <div>
        <h3>regARIMA model</h3>
        <KV
          items={[
            ['ARIMA', <span className="mono">{m.arima ?? ''}</span>],
            ['transform', b.transform],
            ['AICc', fmt(m.aicc, 2)],
            ['AIC', fmt(m.aic, 2)],
            ['BIC', fmt(m.bic, 2)],
            ['log-likelihood', fmt(m.loglik, 2)],
            ['observations', String(m.nobs ?? '')],
            ['regressors', String(m.nreg ?? '')],
          ]}
        />
        <h3>ARMA coefficients</h3>
        <CoefTable rows={arimaCoefs} />
        <h3>Regressors (calendar, holiday, user)</h3>
        <CoefTable rows={m.regressors} />
      </div>
      <div>
        <h3>Outliers ({m.outliers.length})</h3>
        {m.outliers.length ? (
          <table className="grid">
            <thead>
              <tr>
                <th>type</th>
                <th>date</th>
                <th className="num">estimate</th>
                <th className="num">t</th>
              </tr>
            </thead>
            <tbody>
              {m.outliers.map((o) => (
                <tr key={o.name}>
                  <td>{o.type}</td>
                  <td>{o.date}</td>
                  <td className="num">{fmt(o.est, 4)}</td>
                  <td className="num">{fmt(o.t, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">none</p>
        )}
        <h3>seas() call</h3>
        <pre className="mono">{b.spec_call}</pre>
        <p className="muted">spec hash {b.spec_hash}</p>
      </div>
    </div>
  );
}
