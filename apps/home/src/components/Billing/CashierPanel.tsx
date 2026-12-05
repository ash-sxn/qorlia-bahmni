import { Button, Tag, TextInput } from '@bahmni/design-system';
import { useQuery } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { invoiceName, money } from './billingFormat';
import styles from './BillingPage.module.scss';
import { BillingSessionExpired, getInvoices } from './billingService';
import cashier from './CashierPanel.module.scss';
import { printBill } from './cashierPrint';

const PAGE_SIZE = 25;

const formatDate = (value: string | false) =>
  value
    ? new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeZone: 'UTC',
      }).format(new Date(`${value}T00:00:00Z`))
    : 'No date';

type Mode = 'collect' | 'refund';

const paidLabel = (state: string) =>
  state === 'partial'
    ? 'Part paid'
    : state === 'in_payment'
      ? 'In payment'
      : 'Paid';

/**
 * The cashier's queue: posted bills that still have money to collect, or bills
 * that already took money and may need a refund. Payment, refunds and printing
 * open the same reviewed native workflows as the Accounting view.
 */
export function CashierPanel({
  uid,
  notice,
  takePayment,
  refund,
  print,
  reconnect,
}: {
  uid: number;
  notice: string;
  takePayment: (invoiceId: number) => void;
  refund: (invoiceId: number) => void;
  print: (invoiceId: number) => void;
  reconnect: () => void;
}) {
  const [search, setSearch] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [mode, setMode] = useState<Mode>('collect');
  const [printFailure, setPrintFailure] = useState<number | null>(null);
  const collecting = mode === 'collect';
  const bills = useQuery({
    queryKey: ['billing', 'cashier', uid, mode, submittedSearch, offset],
    queryFn: () =>
      getInvoices(
        submittedSearch,
        offset,
        undefined,
        collecting ? { unpaidOnly: true } : { paidOnly: true },
      ),
    retry: false,
    refetchOnMount: 'always',
  });

  if (bills.error instanceof BillingSessionExpired)
    return (
      <section className={styles.card} role="alert">
        <p>Your Billing session expired. Reconnect to continue.</p>
        <Button kind="tertiary" onClick={reconnect}>
          Reconnect Billing
        </Button>
      </section>
    );

  const rows = bills.data?.slice(0, PAGE_SIZE) ?? [];
  const hasMore = (bills.data?.length ?? 0) > PAGE_SIZE;
  const currencies = new Set(rows.map((bill) => bill.currency_id[1]));
  const singleCurrency = currencies.size === 1 ? [...currencies][0] : null;
  const totalDue = rows.reduce((sum, bill) => sum + bill.amount_residual, 0);

  const switchMode = (next: Mode) => {
    if (next === mode) return;
    setMode(next);
    setOffset(0);
    setPrintFailure(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setOffset(0);
    setSubmittedSearch(search.trim());
  };

  return (
    <section className={cashier.panel} aria-labelledby="cashier-heading">
      <div className={cashier.header}>
        <div>
          <h2 id="cashier-heading">
            {collecting ? 'Bills to collect' : 'Paid bills'}
          </h2>
          <p className={cashier.subtle}>
            {collecting
              ? 'Finalised bills with an amount still due.'
              : 'Bills that took a payment. Refund one from here.'}
          </p>
        </div>
        {bills.isSuccess && collecting ? (
          <dl className={cashier.summary}>
            <div>
              <dt>Waiting</dt>
              <dd>
                {rows.length}
                {hasMore ? '+' : ''}
              </dd>
            </div>
            <div>
              <dt>Due{hasMore ? ' on this page' : ''}</dt>
              <dd>
                {singleCurrency
                  ? money(totalDue, singleCurrency)
                  : rows.length
                    ? 'Mixed currencies'
                    : money(0, 'INR')}
              </dd>
            </div>
          </dl>
        ) : null}
      </div>

      {notice ? (
        <p className={cashier.notice} role="status">
          {notice}
        </p>
      ) : null}

      <div className={cashier.modes} role="group" aria-label="Show bills">
        <Button
          size="sm"
          kind={collecting ? 'tertiary' : 'ghost'}
          aria-pressed={collecting}
          onClick={() => switchMode('collect')}
        >
          To collect
        </Button>
        <Button
          size="sm"
          kind={collecting ? 'ghost' : 'tertiary'}
          aria-pressed={!collecting}
          onClick={() => switchMode('refund')}
        >
          Paid
        </Button>
      </div>

      <form className={cashier.search} onSubmit={submit} role="search">
        <TextInput
          id="cashier-search"
          labelText="Search patient or bill number"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Button type="submit" size="md" kind="tertiary">
          Search
        </Button>
      </form>

      {bills.isPending ? <p role="status">Loading bills...</p> : null}
      {bills.isError ? (
        <div role="alert">
          <p>Bills could not be loaded.</p>
          <Button kind="tertiary" onClick={() => void bills.refetch()}>
            Try again
          </Button>
        </div>
      ) : null}
      {bills.isSuccess && rows.length === 0 ? (
        <p className={cashier.empty}>
          {collecting
            ? submittedSearch
              ? 'No bills waiting for payment match this search.'
              : 'No bills waiting for payment.'
            : submittedSearch
              ? 'No paid bills match this search.'
              : 'No paid bills.'}
        </p>
      ) : null}

      {rows.length ? (
        <div className={`${styles.tableScroll} ${cashier.compact}`}>
          <table>
            <caption className={cashier.visuallyHidden}>
              {collecting ? 'Bills waiting for payment' : 'Paid bills'}
            </caption>
            <thead>
              <tr>
                <th scope="col">Patient</th>
                <th scope="col">Bill</th>
                <th scope="col">Date</th>
                <th scope="col" className={cashier.amount}>
                  Total
                </th>
                <th scope="col" className={cashier.amount}>
                  {collecting ? 'Due' : 'Paid'}
                </th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className={cashier.visuallyHidden}>Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((bill) => {
                const name = invoiceName(bill);
                return (
                  <tr key={bill.id}>
                    <td className={cashier.patient}>
                      {bill.partner_id ? bill.partner_id[1] : 'No patient'}
                    </td>
                    <td>{name}</td>
                    <td>{formatDate(bill.invoice_date)}</td>
                    <td className={cashier.amount}>
                      {money(bill.amount_total, bill.currency_id[1])}
                    </td>
                    <td className={`${cashier.amount} ${cashier.due}`}>
                      {money(
                        collecting
                          ? bill.amount_residual
                          : bill.amount_total - bill.amount_residual,
                        bill.currency_id[1],
                      )}
                    </td>
                    <td>
                      {!collecting ? (
                        <Tag type="green" size="sm">
                          {paidLabel(bill.payment_state)}
                        </Tag>
                      ) : bill.payment_state === 'partial' ? (
                        <Tag type="blue" size="sm">
                          Part paid
                        </Tag>
                      ) : (
                        <Tag type="warm-gray" size="sm">
                          Unpaid
                        </Tag>
                      )}
                    </td>
                    <td>
                      <div className={cashier.actions}>
                        {collecting ? (
                          <Button
                            size="sm"
                            onClick={() => takePayment(bill.id)}
                            aria-label={`Take payment for ${name}`}
                          >
                            Take payment
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            kind="tertiary"
                            onClick={() => refund(bill.id)}
                            aria-label={`Refund ${name}`}
                          >
                            Refund
                          </Button>
                        )}
                        <Button
                          size="sm"
                          kind="ghost"
                          onClick={() => {
                            setPrintFailure(null);
                            printBill(bill.id).catch(() =>
                              setPrintFailure(bill.id),
                            );
                          }}
                          aria-label={`Print ${name}`}
                        >
                          Print
                        </Button>
                      </div>
                      {printFailure === bill.id ? (
                        <p role="alert" className={cashier.subtle}>
                          The bill PDF could not be opened.{' '}
                          <Button
                            kind="ghost"
                            size="sm"
                            onClick={() => print(bill.id)}
                          >
                            Other formats
                          </Button>
                        </p>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {offset > 0 || hasMore ? (
        <div className={cashier.pager}>
          <Button
            kind="tertiary"
            size="sm"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            Previous
          </Button>
          <Button
            kind="tertiary"
            size="sm"
            disabled={!hasMore}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            Next
          </Button>
        </div>
      ) : null}
    </section>
  );
}
