import { McpToolInspector } from "@/components/mcp/mcp-tool-inspector";
import { PaymentPlayground } from "@/components/playground/payment-playground";

export default function PlaygroundPage() {
  return (
    <div className="space-y-6">
      <PaymentPlayground />
      <McpToolInspector />
    </div>
  );
}
