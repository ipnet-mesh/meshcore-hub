import { SenderNameRef } from "@/components/EntityLinks";

// Channel messages start with the sender's name, which is at most 32 bytes.
const TYPED_SENDER = /^([^:\n[][^:\n]{0,31}):\s+([\s\S]+)$/;

/** Message text; in a channel, the typed sender links to a node search. */
export function MessageText({
  text,
  isChannel,
}: {
  text: string;
  isChannel: boolean;
}) {
  const match = isChannel ? TYPED_SENDER.exec(text) : null;
  if (!match) return <>{text}</>;
  return (
    <>
      <SenderNameRef name={match[1]} />: {match[2]}
    </>
  );
}
