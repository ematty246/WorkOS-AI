import { useState } from "react";
import { ArrowUpDown, ChevronRight, Plus, History } from "lucide-react";
import { Avatar, Badge, Empty, Head, Modal, SearchInput } from "./ui";
import { useWork, prettyDate } from "../services/context";
import { statuses, money } from "../services/api";
import { rows } from "../services/records";

/** Read-only preview tables (demonstration data). */
export function Grid({
  page,
  limit,
  query = "",
  filter = "All",
}: {
  page: string;
  limit?: number;
  query?: string;
  filter?: string;
}) {
  const { s, detail } = useWork(),
    data = rows(s, page),
    [sort, order] = useState({ column: -1, ascending: true });
  let items = data.rows.filter(
    (r) =>
      r.join(" ").toLowerCase().includes(query.toLowerCase()) &&
      (filter === "All" || r.includes(filter)),
  );
  if (sort.column >= 0)
    items.sort(
      (a, b) =>
        a[sort.column].localeCompare(b[sort.column], "en", { numeric: true }) *
        (sort.ascending ? 1 : -1),
    );
  if (limit) items = items.slice(0, limit);
  const moneyCol = (c: string) => ["Amount", "Unit price"].includes(c);
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {data.cols.map((c, i) => (
              <th
                key={c}
                className={moneyCol(c) ? "right" : undefined}
                aria-sort={sort.column === i ? (sort.ascending ? "ascending" : "descending") : undefined}
              >
                <button
                  type="button"
                  onClick={() =>
                    order({
                      column: i,
                      ascending: sort.column !== i || !sort.ascending,
                    })
                  }
                >
                  {c}
                  <ArrowUpDown aria-hidden="true" />
                </button>
              </th>
            ))}
            <th aria-label="Open" />
          </tr>
        </thead>
        <tbody>
          {items.map((r) => (
            <tr key={r[0]} onClick={() => detail(page, r[0])}>
              {r.map((v, i) => (
                <td key={i} className={moneyCol(data.cols[i]) ? "right money" : undefined}>
                  {data.cols[i] === "Status" ? (
                    <Badge value={v} />
                  ) : i === 0 ? (
                    <button
                      type="button"
                      className="text-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        detail(page, r[0]);
                      }}
                    >
                      {v}
                    </button>
                  ) : i === 1 && ["Customers", "Employees"].includes(page) ? (
                    <span className="person">
                      <Avatar name={v} size="sm" />
                      <span>{v}</span>
                    </span>
                  ) : (
                    v
                  )}
                </td>
              ))}
              <td className="chev">
                <ChevronRight aria-hidden="true" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!items.length && <Empty />}
    </div>
  );
}
export function Records({ page }: { page: string }) {
  const { s } = useWork(),
    [query, search] = useState(""),
    [filter, setFilter] = useState("All"),
    data = rows(s, page);
  const col = data.cols.indexOf("Status"),
    options =
      page === "Jobs" ? statuses : [...new Set(data.rows.map((r) => r[col]).filter(Boolean))];
  const count = (o: string) => (o === "All" ? data.rows.length : data.rows.filter((r) => r.includes(o)).length);
  return (
    <div className="page">
      <Head title={page} sub="Demonstration records · read-only preview">
        {data.form && (
          <button type="button" className="primary" disabled title="Preview is read-only">
            <Plus />
            {page === "Invoices"
              ? "Generate invoice"
              : (page === "Jobs" ? "Create " : "Add ") + data.form.toLowerCase()}
          </button>
        )}
      </Head>
      <section className="panel">
        {options.length > 0 && (
          <div className="chips" role="group" aria-label="Filter by status">
            {["All", ...options].map((o) => (
              <button
                type="button"
                className={"chip" + (o === filter ? " selected" : "")}
                aria-pressed={o === filter}
                key={o}
                onClick={() => setFilter(o)}
              >
                {o}
                <b>{count(o)}</b>
              </button>
            ))}
          </div>
        )}
        <div className="toolbar">
          <SearchInput placeholder={"Search " + page.toLowerCase()} value={query} onChange={search} />
          <span className="count">{data.rows.length} records</span>
        </div>
        <Grid page={page} query={query} filter={filter} />
      </section>
    </div>
  );
}
export function Detail({ page, id, close }: { page: string; id: string; close: () => void }) {
  const { s } = useWork(),
    data = rows(s, page),
    row = data.rows.find((r) => r[0] === id);
  if (!row) return null;
  const j = s.jobs.find((j) => j.id === id),
    e = s.employees.find((e) => e.id === id),
    b = [...s.invoices, ...s.quotations].find((b) => b.id === id);
  const history = s.jobs.filter((j) => (page === "Employees" ? j.employee === id : j.customer === id));
  const bills = s.invoices.filter((b) => history.some((j) => j.id === b.job));
  const extra = j
    ? [
        ["Appointment", prettyDate(j.date) + " · " + j.time],
        ["Priority", j.priority],
      ]
    : b
      ? [
          ["Job", b.job],
          ["Labour", money(b.labour)],
          ["Materials", money(b.materials)],
        ]
      : e
        ? [
            ["Phone", e.phone],
            ["Completed jobs", String(history.filter((j) => j.status === "Completed").length)],
          ]
        : page === "Customers"
          ? [
              [
                "Total paid",
                money(bills.filter((b) => b.status === "Paid").reduce((a, b) => a + b.materials + b.labour, 0)),
              ],
              [
                "Outstanding",
                money(bills.filter((b) => b.status !== "Paid").reduce((a, b) => a + b.materials + b.labour, 0)),
              ],
            ]
          : [];
  const status = data.cols.indexOf("Status");
  return (
    <Modal
      variant="drawer"
      title={page === "Customers" || e ? row[1] : id}
      subtitle={page.replace(/s$/, "") + " · " + id}
      badge={status >= 0 ? <Badge value={row[status]} /> : undefined}
      close={close}
    >
      <div className="modal-scroll">
        <div className="modal-body">
          {(page === "Customers" || e) && (
            <div className="person">
              <Avatar name={row[1]} size="lg" />
              <span>
                <b style={{ fontSize: 15 }}>{row[1]}</b>
                <small>{page === "Customers" ? "Customer" : "Team member"}</small>
              </span>
            </div>
          )}
          <dl className="dl">
            {[...data.cols.map((c, i) => [c, row[i]]), ...extra].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{label === "Status" ? <Badge value={value} /> : value}</dd>
              </div>
            ))}
          </dl>
          {(page === "Customers" || page === "Employees") && (
            <div className="detail-section">
              <div className="section-head">
                <h3>
                  <History aria-hidden="true" /> Service history <span className="count">{history.length}</span>
                </h3>
              </div>
              {history.length ? (
                <div className="card-list">
                  {history.map((j) => (
                    <div className="list-item" key={j.id}>
                      <span className="row-main">
                        <b>{j.service}</b>
                        <small>
                          {prettyDate(j.date)} · {j.id}
                        </small>
                      </span>
                      <Badge value={j.status} />
                    </div>
                  ))}
                </div>
              ) : (
                <p className="list-empty">No service visits yet.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
