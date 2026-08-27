import { useState } from "react";
import "./App.css";

// ---------- Mock Data ----------
const invoices = [
  { invoiceId: "INV-1001", customer: "Acme Corp", amount: 5000 },
  { invoiceId: "INV-1002", customer: "Globex Inc", amount: 3200 },
  { invoiceId: "INV-1003", customer: "Initech", amount: 7800 },
  { invoiceId: "INV-1004", customer: "Umbrella LLC", amount: 1500 },
  { invoiceId: "INV-1005", customer: "Wayne Enterprises", amount: 9999 },
];

const initialPayments = [
  { paymentId: "PAY-001", customer: "Acme Corp", amount: 5000, invoiceId: "INV-1001", override: null },
  { paymentId: "PAY-002", customer: "Globex Inc", amount: 3200, invoiceId: "INV-1002", override: null },
  { paymentId: "PAY-003", customer: "Initech", amount: 7000, invoiceId: "INV-1003", override: null }, // amount mismatch
  { paymentId: "PAY-004", customer: "Umbrella LLC", amount: 1500, invoiceId: "INV-1004", override: null },
  { paymentId: "PAY-005", customer: "Hooli", amount: 4200, invoiceId: "INV-1006", override: null }, // no invoice found
  { paymentId: "PAY-006", customer: "Wayne Enterprises", amount: 9999, invoiceId: "INV-1005", override: null },
];

// ---------- Core Matching Logic (existing) ----------
function getAutoStatus(payment) {
  const matchedInvoice = invoices.find(
    (inv) => inv.customer === payment.customer && inv.amount === payment.amount
  );
  return matchedInvoice ? "Matched" : "Unmatched";
}

function getMismatchReason(payment) {
  const sameCustomerInvoice = invoices.find((inv) => inv.customer === payment.customer);
  if (sameCustomerInvoice) {
    return `Amount mismatch: Payment $${payment.amount.toLocaleString()} vs ${sameCustomerInvoice.invoiceId} $${sameCustomerInvoice.amount.toLocaleString()}`;
  }
  const invoiceExists = invoices.find((inv) => inv.invoiceId === payment.invoiceId);
  if (!invoiceExists) {
    return "Invoice not found for this payment.";
  }
  return "Customer name does not match invoice records.";
}

// ---------- AI-Assisted Matching ----------
// Simple local "AI" scoring: no external API, just string similarity + amount closeness.

// Dice coefficient bigram similarity (0 to 1) — a lightweight local text-similarity technique
function nameSimilarity(a, b) {
  const s1 = a.toLowerCase();
  const s2 = b.toLowerCase();
  if (s1 === s2) return 1;

  const bigrams = (s) => {
    const arr = [];
    for (let i = 0; i < s.length - 1; i++) arr.push(s.substring(i, i + 2));
    return arr;
  };

  const b1 = bigrams(s1);
  const b2 = [...bigrams(s2)];
  if (b1.length === 0 || b2.length === 0) return 0;

  let matches = 0;
  for (const bg of b1) {
    const idx = b2.indexOf(bg);
    if (idx !== -1) {
      matches++;
      b2.splice(idx, 1);
    }
  }
  return (2 * matches) / (b1.length + bigrams(s2).length);
}

function getAIRecommendation(payment) {
  let bestInvoice = null;
  let bestScore = -1;
  let bestCustSim = 0;
  let bestAmtDiff = 0;

  invoices.forEach((inv) => {
    const custSim = nameSimilarity(payment.customer, inv.customer);
    const amtDiff = Math.abs(payment.amount - inv.amount);
    const maxAmt = Math.max(payment.amount, inv.amount, 1);
    const amtSim = Math.max(0, 1 - amtDiff / maxAmt);
    const score = Math.round(custSim * 60 + amtSim * 40);

    if (score > bestScore) {
      bestScore = score;
      bestInvoice = inv;
      bestCustSim = custSim;
      bestAmtDiff = amtDiff;
    }
  });

  const CONFIDENCE_THRESHOLD = 50;

  if (!bestInvoice || bestScore < CONFIDENCE_THRESHOLD) {
    return {
      found: false,
      confidence: 95,
      action: "Send to exception queue.",
    };
  }

  let reason;
  if (bestCustSim === 1 && bestAmtDiff === 0) {
    reason = "Customer and amount both match exactly.";
  } else if (bestCustSim === 1) {
    reason = "Customer matches and payment amount is close to invoice amount.";
  } else if (bestCustSim > 0.6) {
    reason = "Customer name is similar and payment amount is close to invoice amount.";
  } else {
    reason = "Payment amount is close to invoice amount, but customer name differs.";
  }

  return {
    found: true,
    invoiceId: bestInvoice.invoiceId,
    confidence: bestScore,
    reason,
    amountDiff: bestAmtDiff,
  };
}

// ---------- App Component ----------
function App() {
  const [payments, setPayments] = useState(initialPayments);
  const [filter, setFilter] = useState("All");
  const [reviewId, setReviewId] = useState(null);

  // Attach computed status to every payment (respecting manual overrides from Accept Match)
  const enriched = payments.map((p) => {
    const autoStatus = getAutoStatus(p);
    const status = p.override === "Matched" ? "Matched" : autoStatus;
    return { ...p, status };
  });

  // ---- KPI Calculations ----
  const totalPayments = enriched.length;
  const matchedPayments = enriched.filter((p) => p.status === "Matched").length;
  const unmatchedPayments = totalPayments - matchedPayments;
  const matchRate = totalPayments === 0 ? "0.0" : ((matchedPayments / totalPayments) * 100).toFixed(1);
  const totalPaymentValue = enriched.reduce((sum, p) => sum + p.amount, 0);
  const unappliedCash = enriched
    .filter((p) => p.status === "Unmatched")
    .reduce((sum, p) => sum + p.amount, 0);

  const filteredPayments = enriched.filter((p) => {
    if (filter === "All") return true;
    return p.status === filter;
  });

  const reviewPayment = enriched.find((p) => p.paymentId === reviewId) || null;
  const aiRecommendation = reviewPayment ? getAIRecommendation(reviewPayment) : null;

  // ---- Handlers ----
  function handleAccept() {
    if (!reviewPayment) return;
    setPayments((prev) =>
      prev.map((p) =>
        p.paymentId === reviewPayment.paymentId
          ? {
              ...p,
              invoiceId:
                aiRecommendation && aiRecommendation.found ? aiRecommendation.invoiceId : p.invoiceId,
              override: "Matched",
            }
          : p
      )
    );
    setReviewId(null);
  }

  function handleReject() {
    setReviewId(null);
  }

  function confidenceClass(score) {
    if (score >= 80) return "confidence high";
    if (score >= 50) return "confidence medium";
    return "confidence low";
  }

  return (
    <div className="app-container">
      <header className="app-header">
        <h1>O2C Cash Application</h1>
        <p>Payment and Invoice Matching Dashboard</p>
      </header>

      {/* KPI Cards */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <h2>{totalPayments}</h2>
          <p>Total Payments</p>
        </div>
        <div className="kpi-card matched">
          <h2>{matchedPayments}</h2>
          <p>Matched Payments</p>
        </div>
        <div className="kpi-card unmatched">
          <h2>{unmatchedPayments}</h2>
          <p>Unmatched Payments</p>
        </div>
        <div className="kpi-card">
          <h2>{matchRate}%</h2>
          <p>Match Rate</p>
        </div>
        <div className="kpi-card">
          <h2>${totalPaymentValue.toLocaleString()}</h2>
          <p>Total Payment Value</p>
        </div>
        <div className="kpi-card unmatched">
          <h2>${unappliedCash.toLocaleString()}</h2>
          <p>Unapplied Cash</p>
        </div>
      </section>

      {/* Filter Buttons */}
      <section className="filter-bar">
        {["All", "Matched", "Unmatched"].map((option) => (
          <button
            key={option}
            className={filter === option ? "filter-btn active" : "filter-btn"}
            onClick={() => setFilter(option)}
          >
            {option}
          </button>
        ))}
      </section>

      {/* Payment Table */}
      <section className="table-section">
        <table>
          <thead>
            <tr>
              <th>Payment ID</th>
              <th>Customer</th>
              <th>Amount</th>
              <th>Invoice ID</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {filteredPayments.map((p) => (
              <tr key={p.paymentId}>
                <td>{p.paymentId}</td>
                <td>{p.customer}</td>
                <td>${p.amount.toLocaleString()}</td>
                <td>{p.invoiceId}</td>
                <td>
                  <span className={p.status === "Matched" ? "status matched" : "status unmatched"}>
                    {p.status}
                  </span>
                </td>
                <td>
                  {p.status === "Unmatched" && (
                    <button className="review-btn" onClick={() => setReviewId(p.paymentId)}>
                      Review
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Review Panel */}
      {reviewPayment && (
        <section className="review-panel">
          <div className="review-header">
            <h3>Review Payment — {reviewPayment.paymentId}</h3>
            <button className="close-btn" onClick={() => setReviewId(null)}>
              ✕
            </button>
          </div>

          <div className="review-details">
            <p><strong>Customer:</strong> {reviewPayment.customer}</p>
            <p><strong>Amount:</strong> ${reviewPayment.amount.toLocaleString()}</p>
            <p><strong>Referenced Invoice:</strong> {reviewPayment.invoiceId}</p>
            <p className="mismatch-reason"><strong>Issue:</strong> {getMismatchReason(reviewPayment)}</p>
          </div>

          <div className="ai-box">
            <h4>🤖 AI Recommendation <span className="ai-label">(AI-Assisted Matching)</span></h4>

            {aiRecommendation.found ? (
              <>
                <p><strong>Possible Invoice:</strong> {aiRecommendation.invoiceId}</p>
                <p>
                  <strong>Confidence:</strong>{" "}
                  <span className={confidenceClass(aiRecommendation.confidence)}>
                    {aiRecommendation.confidence}%
                  </span>
                </p>
                <p><strong>Reason:</strong> {aiRecommendation.reason}</p>
                <p><strong>Amount Difference:</strong> ${aiRecommendation.amountDiff.toLocaleString()}</p>
              </>
            ) : (
              <>
                <p>No suitable invoice found.</p>
                <p>
                  <strong>Confidence:</strong>{" "}
                  <span className="confidence high">{aiRecommendation.confidence}%</span>
                </p>
                <p><strong>Action:</strong> {aiRecommendation.action}</p>
              </>
            )}
          </div>

          <div className="review-actions">
            <button className="accept-btn" onClick={handleAccept}>
              Accept Match
            </button>
            <button className="reject-btn" onClick={handleReject}>
              Reject
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

export default App;