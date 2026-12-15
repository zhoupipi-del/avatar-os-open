import React from "react";

export interface CompanionDashboardProps {
  stageName: string;
  companionDays: number;
  familiarity: number;
  trust: number;
  attachment: number;
  memoryCategories: Record<string, number>;
}

export function summarizeMemoryCount(memoryCategories: Record<string, number>): number {
  return Object.values(memoryCategories).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);
}

export const CompanionDashboard: React.FC<CompanionDashboardProps> = ({
  stageName,
  companionDays,
  familiarity,
  trust,
  attachment,
  memoryCategories,
}) => {
  const totalMemories = summarizeMemoryCount(memoryCategories);

  return (
    <div style={{ padding: 16, borderRadius: 12, background: "rgba(18, 22, 32, 0.92)", color: "#f8fafc" }}>
      <h3 style={{ margin: "0 0 8px" }}>陪伴仪表盘 · {stageName}</h3>
      <p style={{ margin: "0 0 12px", fontSize: 13, color: "#94a3b8" }}>
        相伴第 {companionDays} 天 · 累计长期记忆 {totalMemories} 条
      </p>
      <div style={{ display: "grid", gap: 8, fontSize: 12 }}>
        <div>熟悉度：{Math.round(familiarity * 100)}%</div>
        <div>信任度：{Math.round(trust * 100)}%</div>
        <div>依恋度：{Math.round(attachment * 100)}%</div>
      </div>
      <div style={{ marginTop: 12, display: "flex", flexWrap: "wrap", gap: 6 }}>
        {Object.entries(memoryCategories).map(([cat, count]) => (
          <span
            key={cat}
            style={{
              padding: "2px 8px",
              borderRadius: 999,
              background: "rgba(99, 102, 241, 0.2)",
              fontSize: 11,
            }}
          >
            {cat}: {count}
          </span>
        ))}
      </div>
    </div>
  );
};
