"use client";

import { useMemo } from "react";
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Handle,
  Position,
  type NodeProps,
} from "@xyflow/react";
import {
  AppWindow,
  Database,
  CreditCard,
  Layers,
  Globe2,
  Maximize2,
} from "lucide-react";
import type { RunPhase, ScenarioId } from "@/lib/types";
import "@xyflow/react/dist/style.css";

const icons = {
  store: AppWindow,
  checkout: Layers,
  gateway: CreditCard,
  ledger: Database,
  cache: Globe2,
};
function ServiceNode({ data }: NodeProps) {
  const key = data.kind as keyof typeof icons,
    Icon = icons[key];
  return (
    <div className={`service-node ${data.state}`}>
      <Handle
        type="target"
        position={
          data.kind === "gateway" ||
          data.kind === "ledger" ||
          data.kind === "cache"
            ? Position.Top
            : Position.Left
        }
      />
      <span className={`service-icon ${data.state}`}>
        <Icon size={19} strokeWidth={1.7} />
      </span>
      <div>
        <strong>{String(data.label)}</strong>
        <small>
          <i className={`status-dot ${data.state}`} />
          {String(data.subtitle)}
        </small>
      </div>
      <Handle
        type="source"
        position={data.kind === "checkout" ? Position.Bottom : Position.Right}
      />
    </div>
  );
}
const nodeTypes = { service: ServiceNode };

export default function ServiceMap({
  phase,
  scenario,
  onSelect,
}: {
  phase: RunPhase;
  scenario: ScenarioId;
  onSelect: (service: string) => void;
}) {
  const unhealthy = [
    "detected",
    "investigating",
    "testing",
    "escalated",
  ].includes(phase);
  const fixed = phase === "verified";
  const { nodes, edges } = useMemo(() => {
    const state = (bad: boolean) =>
      unhealthy && bad ? "degraded" : fixed ? "recovered" : "healthy";
    const all = [
      {
        id: "storefront",
        type: "service",
        position: { x: 0, y: 0 },
        data: {
          kind: "store",
          label: "Storefront",
          subtitle: "Next.js application",
          state: state(false),
        },
      },
      {
        id: "checkout",
        type: "service",
        position: { x: 350, y: 0 },
        data: {
          kind: "checkout",
          label: "Checkout API",
          subtitle: unhealthy ? "Investigation active" : "Requests completing",
          state: state(true),
        },
      },
      {
        id: "gateway",
        type: "service",
        position: { x: 0, y: 170 },
        data: {
          kind: "gateway",
          label: scenario === "cache" ? "Catalog service" : "Payment gateway",
          subtitle: unhealthy
            ? scenario === "cache"
              ? "Price mismatch"
              : "Acknowledgement lost"
            : "Responding normally",
          state: state(true),
        },
      },
      {
        id: "ledger",
        type: "service",
        position: { x: 350, y: 170 },
        data: {
          kind: scenario === "cache" ? "cache" : "ledger",
          label: scenario === "cache" ? "Price cache" : "Payment ledger",
          subtitle: unhealthy
            ? scenario === "cache"
              ? "Tenant boundary failed"
              : "Duplicate writes"
            : "Integrity checks passing",
          state: state(true),
        },
      },
    ];
    return {
      nodes: all,
      edges: [
        { id: "a", source: "storefront", target: "checkout" },
        { id: "b", source: "checkout", target: "gateway" },
        { id: "c", source: "checkout", target: "ledger" },
      ].map((e) => ({
        ...e,
        type: "smoothstep",
        animated: unhealthy,
        style: {
          stroke: unhealthy && e.id !== "a" ? "#dc9354" : "#c4cdd0",
          strokeWidth: 1.6,
        },
      })),
    };
  }, [unhealthy, fixed, scenario]);
  return (
    <div className="topology-canvas" aria-label="Interactive service topology">
      <div className="topology-desktop-flow">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.06 }}
          minZoom={0.4}
          maxZoom={1.3}
          nodesDraggable={false}
          nodesConnectable={false}
          zoomOnScroll={false}
          preventScrolling={false}
          onNodeClick={(_, node) => onSelect(String(node.data.label))}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={18}
            size={1}
            color="#dce2e5"
          />
        </ReactFlow>
      </div>
      <div className="topology-mobile-list">
        {nodes.map((node) => {
          const Icon = icons[node.data.kind as keyof typeof icons];
          return (
            <button
              key={node.id}
              className={`mobile-service ${node.data.state}`}
              onClick={() => onSelect(String(node.data.label))}
            >
              <span className={`service-icon ${node.data.state}`}>
                <Icon size={18} />
              </span>
              <span>
                <strong>{String(node.data.label)}</strong>
                <small>{String(node.data.subtitle)}</small>
              </span>
              <i className={`status-dot ${node.data.state}`} />
            </button>
          );
        })}
      </div>
      <span className="topology-hint">
        <Maximize2 size={11} /> Select a service to inspect its evidence
      </span>
    </div>
  );
}
