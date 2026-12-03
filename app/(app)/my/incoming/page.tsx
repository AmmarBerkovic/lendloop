import { RequestList } from "@/components/requests/RequestList";

export const metadata = { title: "Incoming requests" };

export default function Page() {
  return <RequestList role="owner" />;
}
