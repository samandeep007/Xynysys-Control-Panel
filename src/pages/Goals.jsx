import React, { useEffect, useState } from 'react';
import { Target, TrendingUp } from 'lucide-react';
import api from '../services/api';

export default function Goals() {
  const [data, setData] = useState(null);

  useEffect(() => {
    api.get('/people/me').then((response) => setData(response.data));
  }, []);

  if (!data) {
    return <div className="section-loader">Loading goals…</div>;
  }

  const goals = data.kpis || [];

  return (
    <div className="ops-page">
      <section className="page-heading">
        <div>
          <span className="section-label">OUTCOMES</span>
          <h1>Goals &amp; OKRs</h1>
          <p>
            Your measurable outcomes stay connected to the KPI system already used by Performance.
          </p>
        </div>
      </section>

      <div className="goal-list">
        {goals.map((goal) => {
          const target = Math.max(Number(goal.target) || 0, 1);
          const actual = Number(goal.actual) || 0;
          const percent = Math.min(100, Math.round((actual / target) * 100));
          const statusClass =
            goal.status === 'On Track'
              ? 'active'
              : goal.status === 'Watch'
                ? 'medium'
                : 'critical';

          return (
            <article key={goal._id || goal.name}>
              <div className="goal-top">
                <span>
                  <Target />
                  <b>{goal.objective || goal.name}</b>
                  <small>
                    {goal.scope || 'Individual'} · {goal.period || 'Current period'}
                  </small>
                </span>
                <em className={`status-badge ${statusClass}`}>
                  {goal.status || 'Not Started'}
                </em>
              </div>

              {goal.objective && <h3>{goal.name}</h3>}

              <div className="goal-progress">
                <i style={{ width: `${percent}%` }} />
              </div>

              <footer>
                <span>
                  <TrendingUp />
                  {actual}
                  {goal.unit || ''} / {goal.target ?? 0}
                  {goal.unit || ''}
                </span>
                <strong>{percent}%</strong>
              </footer>
            </article>
          );
        })}

        {!goals.length && (
          <div className="ops-empty">
            <Target />
            <b>No goals assigned yet.</b>
            <span>Goals created through Performance will appear here automatically.</span>
          </div>
        )}
      </div>
    </div>
  );
}
