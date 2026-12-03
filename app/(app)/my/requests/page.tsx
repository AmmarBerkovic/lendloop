import { RequestList } from "@/components/requests/RequestList";

export const metadata = { title: "My requests" };

export default function Page() {
  return <RequestList role="borrower" />;
}
