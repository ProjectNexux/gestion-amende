import { formatFineDeliveryDate, type Delivery } from "@/lib/fine-delivery-status";
import { Badge } from "@/components/ui/Badge";

export function DeliveryBadges({ status }: { status: Delivery }) {
  const { sent, sentAt, visible, failed, notified } = status;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-xs">
      <Badge tone={sent ? "success" : "neutral"} title={sentAt ? formatFineDeliveryDate(sentAt) : sent ? "Destinataires enregistrés sans date de transmission" : "Aucune transmission enregistrée"}>
        {sent ? sentAt ? "Transmis" : "Transmis · date inconnue" : "Non transmis"}
      </Badge>
      <Badge tone={visible ? "info" : "neutral"}>{visible ? "Portail visible" : "Portail masqué"}</Badge>
      {visible && !sent && <Badge tone="warning">Visibilité sans trace de transmission</Badge>}
      {failed > 0 && <Badge tone="danger">{failed} échec{failed > 1 ? "s" : ""} e-mail</Badge>}
      {notified > 0 && <Badge tone="success">{notified} e-mail{notified > 1 ? "s" : ""} envoyé{notified > 1 ? "s" : ""}</Badge>}
    </span>
  );
}
