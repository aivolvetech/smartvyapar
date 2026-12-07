import { Clock } from 'lucide-react';
import { Button } from '../ui';

export function PendingModuleView({
  title,
  description,
  isSoon = false,
  onBackToDashboard,
}: {
  title: string;
  description: string;
  isSoon?: boolean;
  onBackToDashboard?: () => void;
}) {
  return (
    <section className="sv-card">
      <div className="sv-state-box" style={{ padding: '40px 24px' }}>
        <Clock size={30} color="#2563EB" />
        <span className={`sv-badge ${isSoon ? 'sv-badge-info' : 'sv-badge-warning'}`}>
          {isSoon ? 'Coming Soon' : 'Pending Implementation'}
        </span>
        <h2 className="sv-section-title" style={{ marginTop: 6 }}>{title}</h2>
        <p style={{ margin: 0, maxWidth: 520, color: '#64748B', fontSize: 14 }}>
          {description} This module is registered in the DMS navigation structure and is scheduled for a future milestone.
        </p>
        {onBackToDashboard && (
          <div style={{ marginTop: 10 }}>
            <Button variant="primary" onClick={onBackToDashboard}>Return to Dashboard</Button>
          </div>
        )}
      </div>
    </section>
  );
}
