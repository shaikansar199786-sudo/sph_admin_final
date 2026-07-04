import React, { useState, useEffect, useMemo } from 'react';
import { db } from '../../firebase';
import { collection, query, where, getDocs, orderBy, onSnapshot, limit } from 'firebase/firestore';
import { ExternalLink, RotateCcw, Activity, IndianRupee, Building2 } from 'lucide-react';

const parseAnyDateObj = (dateVal) => {
  if (!dateVal) return null;
  if (dateVal.toDate) return dateVal.toDate();
  if (dateVal.seconds) return new Date(dateVal.seconds * 1000);

  if (typeof dateVal === 'string') {
    if (dateVal.includes('T') && (dateVal.endsWith('Z') || dateVal.includes('+'))) {
      const d = new Date(dateVal);
      if (!isNaN(d.getTime())) return d;
    }
    if (dateVal.includes('/')) {
      const parts = dateVal.split('/');
      if (parts.length === 3 && parts[2].length === 4) {
        return new Date(parseInt(parts[2], 10), parseInt(parts[1], 10) - 1, parseInt(parts[0], 10));
      }
    }
    if (dateVal.includes('-')) {
      const parts = dateVal.split('-');
      if (parts.length === 3) {
        if (parts[0].length === 4) {
          return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        } else if (parts[2].length === 4) {
          return new Date(parseInt(parts[2], 10), parseInt(parts[1], 10) - 1, parseInt(parts[0], 10));
        }
      }
    }
  }

  const d = new Date(dateVal);
  if (!isNaN(d.getTime())) return d;
  return null;
};

const safeDateDisplay = (dateObj) => {
  if (!dateObj) return null;
  if (typeof dateObj === 'object' && dateObj.toDate) {
    return dateObj.toDate().toLocaleString();
  }
  if (typeof dateObj === 'string' && dateObj.startsWith('Timestamp(seconds=')) {
    const match = dateObj.match(/seconds=(\d+)/);
    if (match && match[1]) {
      return new Date(parseInt(match[1], 10) * 1000).toLocaleString();
    }
  }
  const d = new Date(dateObj);
  if (isNaN(d.getTime())) {
    return String(dateObj);
  }
  return d.toLocaleString();
};

const parseHTMLDateToDateObj = (htmlDateStr) => {
  if (!htmlDateStr) return null;
  const parts = htmlDateStr.split('-');
  if (parts.length === 3) {
    return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  }
  const fallback = new Date(htmlDateStr);
  return isNaN(fallback.getTime()) ? null : fallback;
};

const isBranchMatchHelper = (itemBranchId, itemBranchName, filterBranchId, branchesList) => {
  if (!filterBranchId || filterBranchId === 'all') return true;
  const selectedBranchName = branchesList.find(b => b.id === filterBranchId)?.name;

  const normalize = (val) => {
    if (!val) return '';
    const str = val.toLowerCase().trim();
    if (str.includes('kphb') || str.includes('kphp')) return 'kphp';
    if (str.includes('chnr') || str.includes('chandanagar') || str.includes('chandnagar')) return 'chandnagar';
    if (str.includes('dsnr') || str.includes('dilsukhnagar') || str.includes('dilshuknagar')) return 'dilshuknagar';
    if (str.includes('nallagandla')) return 'nallagandla';
    return str.replace(/\s*branch\s*/i, '').trim();
  };

  const normId = normalize(itemBranchId);
  const normName = normalize(itemBranchName);
  const normFilterId = normalize(filterBranchId);
  const normFilterName = normalize(selectedBranchName);

  return normId === normFilterId || normId === normFilterName ||
    normName === normFilterId || normName === normFilterName ||
    itemBranchId === filterBranchId || itemBranchName === selectedBranchName;
};

const checkAmountRange = (amt, rangeStr) => {
  if (rangeStr === 'all') return true;
  switch (rangeStr) {
    case '500-1000': return amt >= 500 && amt <= 1000;
    case '1000-2000': return amt >= 1000 && amt <= 2000;
    case '2000-3000': return amt >= 2000 && amt <= 3000;
    case '3000-4000': return amt >= 3000 && amt <= 4000;
    case '4000-5000': return amt >= 4000 && amt <= 5000;
    case '5000+': return amt > 5000;
    default: return true;
  }
};

const HRTotalRevenue = () => {
  const [loading, setLoading] = useState(true);
  const [patients, setPatients] = useState([]);
  const [transactions, setTransactions] = useState([]);
  // medicineForms = alltransactions (same as admin — NOT medicine_forms collection)
  const [medicineForms, setMedicineForms] = useState([]);
  // nutritionPlans fetched from nutrition_plans collection
  const [nutritionPlans, setNutritionPlans] = useState([]);
  const [pendingPats, setPendingPats] = useState([]);
  const [pendingAppts, setPendingAppts] = useState([]);
  const pendingRecordsRaw = useMemo(() => [...pendingPats, ...pendingAppts], [pendingPats, pendingAppts]);
  const [branches, setBranches] = useState([]);
  const [staffMembers, setStaffMembers] = useState([]);

  // Filters
  const [revenueSearch, setRevenueSearch] = useState('');
  const [revenueBranchId, setRevenueBranchId] = useState('all');
  const [revenueDate, setRevenueDate] = useState('');
  const [revenueYear, setRevenueYear] = useState('all');
  const [revenueMonth, setRevenueMonth] = useState('all');
  const [revenueSource, setRevenueSource] = useState('all');
  const [revenueMethod, setRevenueMethod] = useState('all');
  const [revenueSplitType, setRevenueSplitType] = useState('all');
  const [revenueAmountRange, setRevenueAmountRange] = useState('all');
  const [revenueDoctor, setRevenueDoctor] = useState('all');

  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);

  useEffect(() => {
    let active = true;

    // Fetch Branches
    const unsubBranches = onSnapshot(query(collection(db, 'users'), where('role', '==', 'branch')), (snap) => {
      const list = [];
      snap.forEach(d => list.push({ id: d.id, ...d.data() }));
      setBranches(list);
    });

    const unsubPats = onSnapshot(query(collection(db, 'allpatients'), where('pendingAmount', '>', 0)), (snap) => {
      const list = [];
      snap.forEach(d => list.push({ id: d.id, ...d.data() }));
      setPendingPats(list);
    });

    const unsubAppts = () => { };
    setPendingAppts([]);

    const fetchData = async () => {
      try {
        // 1. allpatients — same as admin
        const pSnap = await getDocs(query(collection(db, 'allpatients'), orderBy('createdAt', 'desc'), limit(5000)));
        const pData = [];
        pSnap.forEach(doc => pData.push({ id: doc.id, ...doc.data() }));
        if (active) setPatients(pData);

        // 2. alltransactions — same as admin (used for pharmacy/diet/old consultations)
        const tSnap = await getDocs(query(collection(db, 'alltransactions'), orderBy('timestamp', 'desc'), limit(5000)));
        const tData = [];
        tSnap.forEach(doc => tData.push({ id: doc.id, ...doc.data() }));
        if (active) setTransactions(tData);

        // 3. medicineForms = alltransactions (EXACT match to admin fetchMedicineForms)
        const mfSnap = await getDocs(collection(db, 'alltransactions'));
        const mfData = [];
        mfSnap.forEach(doc => mfData.push({ id: doc.id, ...doc.data() }));
        if (active) setMedicineForms(mfData);

        // 4. nutrition_plans — same as admin
        const npSnap = await getDocs(query(collection(db, 'nutrition_plans'), orderBy('createdAt', 'desc'), limit(2000)));
        const npData = [];
        npSnap.forEach(doc => npData.push({ id: doc.id, ...doc.data() }));
        if (active) setNutritionPlans(npData);

        // 5. Staff members
        const usersSnap = await getDocs(collection(db, 'users'));
        const staffData = [];
        usersSnap.forEach(doc => {
          const data = doc.data();
          if (['doctor', 'staff', 'receptionist', 'hr'].includes(data.role)) {
            staffData.push({ id: doc.id, ...data });
          }
        });
        if (active) setStaffMembers(staffData);
      } catch (err) {
        console.error("Error fetching revenue data", err);
      } finally {
        if (active) setLoading(false);
      }
    };

    fetchData();

    return () => {
      active = false;
      unsubBranches();
      unsubPats();
      unsubAppts();
    };
  }, []);

  const filteredRevenuePatients = useMemo(() => {
    return patients.filter(patient => {
      if (patient.paymentStatus !== 'paid') return false;

      // 1. Search term match (Name or Phone)
      const matchesSearch = !revenueSearch.trim() ||
        (patient.fullName && patient.fullName.toLowerCase().includes(revenueSearch.toLowerCase())) ||
        (patient.phone && patient.phone.includes(revenueSearch.trim()));

      // 2. Branch match
      const matchesBranch = isBranchMatchHelper(patient.branchId, patient.branchName, revenueBranchId, branches);

      // 3. Date / Month match
      let matchesDateRange = true;
      let rawDateStr = patient.paymentCollectedAt || patient.appointmentDate || patient.completedAt || patient.createdAt || patient.date;

      if (rawDateStr) {
        let d = parseAnyDateObj(rawDateStr);

        if (d && !isNaN(d.getTime())) {
          if (revenueDate) {
            const filterDate = parseHTMLDateToDateObj(revenueDate);
            if (filterDate) {
              d.setHours(0, 0, 0, 0);
              filterDate.setHours(0, 0, 0, 0);
              if (d.getTime() !== filterDate.getTime()) matchesDateRange = false;
            }
          } else if (revenueYear !== 'all') {
            if (d.getFullYear() !== parseInt(revenueYear, 10)) {
              matchesDateRange = false;
            } else if (revenueMonth !== 'all') {
              if (d.getMonth() + 1 !== parseInt(revenueMonth, 10)) {
                matchesDateRange = false;
              }
            }
          }
        } else {
          if (revenueDate || revenueYear !== 'all') matchesDateRange = false;
        }
      } else {
        if (revenueDate || revenueYear !== 'all') matchesDateRange = false;
      }

      const matchesSource = revenueSource === 'all' || (patient.source || 'Walk-in') === revenueSource;
      const matchesMethod = revenueMethod === 'all' || patient.paymentMethod === revenueMethod;

      const docName = patient.doctor || patient.doctorName || patient.assignDoctor || 'N/A';
      const matchesDoctor = revenueDoctor === 'all' || docName === revenueDoctor;

      let matchesSplit = true;
      if (revenueSplitType !== 'all') {
        const hasMed = patient.itemsPaid?.medicine > 0;
        let rowType = 'Consultation';
        if (hasMed) {
          rowType = 'Consultation & Medicine Fee';
        }
        matchesSplit = rowType === revenueSplitType;
      }

      let matchesAmount = true;
      if (revenueAmountRange !== 'all') {
        const consAmt = Number(patient.itemsPaid?.consultation !== undefined ? patient.itemsPaid.consultation : (patient.paymentAmount || 0));
        const medAmt = Number(patient.itemsPaid?.medicine || 0);
        const dietAmt = Number(patient.itemsPaid?.dietPlan || 0);
        matchesAmount = checkAmountRange(consAmt, revenueAmountRange) || checkAmountRange(medAmt, revenueAmountRange) || checkAmountRange(dietAmt, revenueAmountRange);
      }

      return matchesSearch && matchesBranch && matchesDateRange && matchesSource && matchesMethod && matchesDoctor && matchesSplit && matchesAmount;
    });
  }, [patients, revenueSearch, revenueBranchId, branches, revenueDate, revenueYear, revenueMonth, revenueSource, revenueMethod, revenueDoctor, revenueSplitType, revenueAmountRange]);

  const filteredPharmacyTransactions = useMemo(() => {
    return transactions.filter(tr => {
      if (tr.type === 'consultation') return false;
      const matchesSearch = !revenueSearch.trim() ||
        (tr.patientName && tr.patientName.toLowerCase().includes(revenueSearch.toLowerCase())) ||
        (tr.patientPhone && tr.patientPhone.includes(revenueSearch.trim()));

      const matchesBranch = isBranchMatchHelper(tr.branchId, tr.branchName, revenueBranchId, branches);

      let matchesDate = true;
      if (tr.timestamp) {
        let d = parseAnyDateObj(tr.timestamp);

        if (d && !isNaN(d.getTime())) {
          if (revenueDate) {
            const filterDate = parseHTMLDateToDateObj(revenueDate);
            if (filterDate) {
              d.setHours(0, 0, 0, 0);
              filterDate.setHours(0, 0, 0, 0);
              if (d.getTime() !== filterDate.getTime()) matchesDate = false;
            }
          } else if (revenueYear !== 'all') {
            if (d.getFullYear() !== parseInt(revenueYear, 10)) {
              matchesDate = false;
            } else if (revenueMonth !== 'all') {
              if (d.getMonth() + 1 !== parseInt(revenueMonth, 10)) {
                matchesDate = false;
              }
            }
          }
        } else {
          if (revenueDate || revenueYear !== 'all') matchesDate = false;
        }
      } else {
        if (revenueDate || revenueYear !== 'all') matchesDate = false;
      }

      const matchesSource = revenueSource === 'all' || (tr.source || 'Walk-in') === revenueSource;
      const matchesMethod = revenueMethod === 'all' || tr.method === revenueMethod;

      const patientDoc = tr.patientId ? patients.find(p => p.id === tr.patientId) : null;
      const docName = tr.doctor || tr.doctorName || tr.prescribedBy || patientDoc?.doctor || patientDoc?.doctorName || patientDoc?.assignDoctor || 'N/A';
      const matchesDoctor = revenueDoctor === 'all' || docName === revenueDoctor;

      let matchesSplit = true;
      if (revenueSplitType !== 'all') {
        const rType = tr.type === 'nutrition' ? 'Diet Plan' : 'Consultation & Medicine Fee';
        matchesSplit = rType === revenueSplitType;
      }

      let matchesAmount = true;
      if (revenueAmountRange !== 'all') {
        matchesAmount = checkAmountRange(Number(tr.amount) || 0, revenueAmountRange);
      }

      return matchesSearch && matchesBranch && matchesDate && matchesSource && matchesMethod && matchesDoctor && matchesSplit && matchesAmount;
    });
  }, [transactions, revenueSearch, revenueBranchId, branches, revenueDate, revenueYear, revenueMonth, revenueSource, revenueMethod, patients, revenueDoctor, revenueSplitType, revenueAmountRange]);

  const filteredMedicineForms = useMemo(() => {
    return medicineForms.filter(form => {
      const matchesSearch = !revenueSearch.trim() ||
        (form.patientName && form.patientName.toLowerCase().includes(revenueSearch.toLowerCase())) ||
        (form.phone && form.phone.includes(revenueSearch.trim()));

      const matchesBranch = isBranchMatchHelper(form.branchId, form.branchName, revenueBranchId, branches);

      let matchesDate = true;
      let rawDateStr = form.createdAt || form.formDate;

      if (rawDateStr) {
        let d = parseAnyDateObj(rawDateStr);

        if (d && !isNaN(d.getTime())) {
          if (revenueDate) {
            const filterDate = parseHTMLDateToDateObj(revenueDate);
            if (filterDate) {
              d.setHours(0, 0, 0, 0);
              filterDate.setHours(0, 0, 0, 0);
              if (d.getTime() !== filterDate.getTime()) matchesDate = false;
            }
          } else if (revenueYear !== 'all') {
            if (d.getFullYear() !== parseInt(revenueYear, 10)) {
              matchesDate = false;
            } else if (revenueMonth !== 'all') {
              if (d.getMonth() + 1 !== parseInt(revenueMonth, 10)) {
                matchesDate = false;
              }
            }
          }
        } else {
          if (revenueDate || revenueYear !== 'all') matchesDate = false;
        }
      } else {
        if (revenueDate || revenueYear !== 'all') matchesDate = false;
      }

      const patientDoc = form.patientId ? patients.find(p => p.id === form.patientId) : null;
      const docName = form.doctor || form.doctorName || patientDoc?.doctor || patientDoc?.doctorName || patientDoc?.assignDoctor || 'N/A';
      const matchesDoctor = revenueDoctor === 'all' || docName === revenueDoctor;

      let matchesSplit = true;
      if (revenueSplitType !== 'all') {
        matchesSplit = 'Consultation & Medicine Fee' === revenueSplitType;
      }

      let matchesAmount = true;
      if (revenueAmountRange !== 'all') {
        matchesAmount = checkAmountRange(Number(form.amountPaid) || 0, revenueAmountRange);
      }

      return matchesSearch && matchesBranch && matchesDate && matchesDoctor && matchesSplit && matchesAmount;
    });
  }, [medicineForms, revenueSearch, revenueBranchId, branches, revenueDate, revenueYear, revenueMonth, patients, revenueDoctor, revenueSplitType, revenueAmountRange]);

  const filteredNutritionPlansForRevenue = [];

  const allHistoryTransactions = useMemo(() => {
    const list = [];

    const parseD = (raw) => {
      if (!raw) return null;
      if (raw.toDate) return raw.toDate();
      if (raw.seconds) return new Date(raw.seconds * 1000);
      return new Date(raw);
    };

    const paidItemsMap = new Map();
    const processedStandaloneDietPlans = new Set();

    const trackPaidItem = (key, itemsPaid) => {
      if (!key) return;
      if (!paidItemsMap.has(key)) paidItemsMap.set(key, { cons: false, med: false, diet: false });
      const entry = paidItemsMap.get(key);
      if (itemsPaid) {
        if (Number(itemsPaid.consultation || 0) > 0) entry.cons = true;
        if (Number(itemsPaid.medicine || 0) > 0) entry.med = true;
        if (Number(itemsPaid.dietPlan || 0) > 0) entry.diet = true;
      } else {
        entry.cons = true;
      }
    };

    // Consultations
    filteredRevenuePatients.forEach(p => {
      const hasMed = p.itemsPaid?.medicine > 0;
      const hasDiet = p.itemsPaid?.dietPlan > 0;
      const hasCons = p.itemsPaid?.consultation > 0 || (!p.itemsPaid?.consultation && !p.itemsPaid?.medicine && !p.itemsPaid?.dietPlan);

      const consAmt = (() => {
        if (p.paymentStatus !== 'paid') return 0;
        let amount = Number(p.paymentAmount || p.amountPaid || p.amount || p.totalAmount || p.consultationFee || 0);
        if (p.itemsPaid) {
          const cons = Number(p.itemsPaid.consultation || 0);
          const med = Number(p.itemsPaid.medicine || 0);
          const diet = Number(p.itemsPaid.dietPlan || 0);
          let other = 0;
          if (Array.isArray(p.itemsPaid.otherFees)) {
            other = p.itemsPaid.otherFees.reduce((acc, f) => acc + Number(f.amount || 0), 0);
          }
          const totalItems = cons + med + diet + other;
          if (totalItems > 0) amount = totalItems;
        }
        return amount;
      })();

      let rowType = 'Consultation';
      if (hasCons && hasMed && hasDiet) rowType = 'Consultation & Medicine Fee / Diet Plan';
      else if (hasCons && hasMed) rowType = 'Consultation & Medicine Fee';
      else if (hasCons && hasDiet) rowType = 'Consultation / Diet Plan';
      else if (!hasCons && hasMed && hasDiet) rowType = 'Medicine Fee / Diet Plan';
      else if (!hasCons && hasDiet) rowType = 'Diet Plan';
      else if (!hasCons && hasMed) rowType = 'Medicine Fee';

      const d = parseD(p.paymentCollectedAt || p.appointmentDate || p.createdAt || p.date);
      const timestamp = d ? d.getTime() : 0;
      let dateStr = safeDateDisplay(p.paymentCollectedAt || p.appointmentDate || p.createdAt || p.date) || "N/A";

      const k1 = p.id ? `${p.id}_${d ? d.toDateString() : ''}` : null;
      if (k1) trackPaidItem(k1, p.itemsPaid);
      const regId = p.registrationId || p.regId || p.regID;
      const k2 = regId ? `${regId}_${d ? d.toDateString() : ''}` : null;
      if (k2) trackPaidItem(k2, p.itemsPaid);

      list.push({
        id: `cons_${p.id}_${Math.random().toString(36).substring(7)}`,
        type: rowType,
        regId: p.registrationId || p.regId || p.regID || (p.id && p.id.startsWith('WK') ? p.id : null) || '-',
        patientName: p.fullName || p.patientName || '-',
        phone: p.phone || p.patientPhone || p.phoneNumber || p.contactNumber || p.contact || '-',
        branch: p.branchName || 'Main Branch',
        doctorName: p.doctor || p.doctorName || p.assignDoctor || '-',
        source: p.source || 'Walk-in',
        amount: consAmt,
        method: (() => {
          const m = (p.paymentMethod || '-').toUpperCase();
          if (m === 'SPLIT' || m === 'APP_SPLIT') return 'CASH/UPI';
          if (['ONLINE_RAZORPAY', 'ONLINE', 'APP', 'PHONEPE', 'GPAY', 'PAYTM', 'UPI'].includes(m)) return 'UPI';
          return m;
        })(),
        dateTime: dateStr,
        timestamp,
        status: p.paymentStatus === 'paid' ? 'PAID' : 'NOT PAID',
        duration: 0,
        itemsPaid: p.itemsPaid || null
      });
    });

    // Old Consultations (from transactions which fetches ALL transactions)
    transactions.forEach(tr => {
      if (tr.type !== 'consultation') return;

      const d = parseD(tr.timestamp);
      const k1 = `${tr.patientId}_${d ? d.toDateString() : ''}`;
      const regId = tr.registrationId || tr.regId || tr.regID || '-';
      const k2 = (regId !== '-') ? `${regId}_${d ? d.toDateString() : ''}` : null;

      if ((k1 && paidItemsMap.get(k1)?.cons) || (k2 && paidItemsMap.get(k2)?.cons)) return; // Already caught in patients loop

      const matchesSearch = !revenueSearch.trim() ||
        (tr.patientName && tr.patientName.toLowerCase().includes(revenueSearch.toLowerCase())) ||
        (tr.phone && tr.phone.includes(revenueSearch.trim())) ||
        (tr.patientPhone && tr.patientPhone.includes(revenueSearch.trim()));

      const matchesBranch = isBranchMatchHelper(tr.branchId, tr.branchName, revenueBranchId, branches);

      let matchesDate = true;
      if (d && !isNaN(d.getTime())) {
        if (revenueDate) {
          const filterDate = parseHTMLDateToDateObj(revenueDate);
          if (filterDate) { d.setHours(0, 0, 0, 0); filterDate.setHours(0, 0, 0, 0); if (d.getTime() !== filterDate.getTime()) matchesDate = false; }
        } else if (revenueYear !== 'all') {
          if (d.getFullYear() !== parseInt(revenueYear, 10)) matchesDate = false;
          else if (revenueMonth !== 'all') { if (d.getMonth() + 1 !== parseInt(revenueMonth, 10)) matchesDate = false; }
        }
      } else {
        if (revenueDate || revenueYear !== 'all') matchesDate = false;
      }

      if (!matchesSearch || !matchesBranch || !matchesDate) return;

      let fullDateTime = 'N/A';
      if (tr.timestamp) {
        if (tr.timestamp.toDate) fullDateTime = tr.timestamp.toDate().toLocaleString('en-IN');
        else fullDateTime = safeDateDisplay(tr.timestamp) || 'N/A';
      }

      const patientDoc = tr.patientId ? patients.find(p => p.id === tr.patientId) : null;

      list.push({
        id: `old_cons_${tr.id || Math.random()}`,
        type: 'Consultation',
        regId: regId !== '-' ? regId : (patientDoc?.registrationId || patientDoc?.regId || patientDoc?.regID || '-'),
        patientName: tr.patientName || tr.fullName || patientDoc?.fullName || '-',
        phone: tr.patientPhone || tr.phone || tr.phoneNumber || patientDoc?.phone || patientDoc?.patientPhone || patientDoc?.phoneNumber || '-',
        branch: tr.branchName || 'Main Branch',
        doctorName: tr.doctor || tr.doctorName || patientDoc?.doctor || patientDoc?.doctorName || patientDoc?.assignDoctor || '-',
        source: tr.source || 'Walk-in',
        amount: Number(tr.amount) || 0,
        method: (() => {
          let m = (tr.method || 'N/A').toUpperCase();
          const isSplit = tr.paymentId && typeof tr.paymentId === 'string' && tr.paymentId.includes('SPLIT');
          if (isSplit || m === 'SPLIT' || m === 'APP_SPLIT') return 'CASH/UPI';
          if (['ONLINE_RAZORPAY', 'ONLINE', 'APP', 'PHONEPE', 'GPAY', 'PAYTM', 'UPI'].includes(m)) return 'UPI';
          return m;
        })(),
        dateTime: fullDateTime,
        timestamp: tr.timestamp?.toMillis ? tr.timestamp.toMillis() : new Date(tr.timestamp).getTime() || 0,
        status: 'PAID',
        duration: 0,
        itemsPaid: tr.itemsPaid || null
      });
    });

    // Pharmacy
    filteredPharmacyTransactions.forEach(tr => {
      if (tr.type === 'consultation') return;
      const patientDoc = tr.patientId ? patients.find(p => p.id === tr.patientId) : null;

      const d = parseD(tr.timestamp);
      const k1 = `${tr.patientId}_${d ? d.toDateString() : ''}`;
      const regId = tr.registrationId || tr.regId || tr.regID || patientDoc?.registrationId || patientDoc?.regId || patientDoc?.regID || '-';
      const k2 = (regId !== '-') ? `${regId}_${d ? d.toDateString() : ''}` : null;

      if (tr.type === 'nutrition') {
        if ((k1 && paidItemsMap.get(k1)?.diet) || (k2 && paidItemsMap.get(k2)?.diet)) return;
        if (k1) processedStandaloneDietPlans.add(k1);
        if (k2) processedStandaloneDietPlans.add(k2);
      } else {
        if ((k1 && paidItemsMap.get(k1)?.med) || (k2 && paidItemsMap.get(k2)?.med)) return;
      }

      const timestamp = d ? d.getTime() : 0;
      let fullDateTime = safeDateDisplay(tr.timestamp) || 'N/A';

      list.push({
        id: `pharm_${tr.id || Math.random()}`,
        type: tr.type === 'nutrition' ? 'Diet Plan' : 'Consultation & Medicine Fee',
        regId: tr.registrationId || tr.regId || tr.regID || patientDoc?.registrationId || patientDoc?.regId || patientDoc?.regID || '-',
        patientName: tr.patientName || tr.fullName || patientDoc?.fullName || '-',
        phone: tr.patientPhone || tr.phone || tr.phoneNumber || patientDoc?.phone || patientDoc?.patientPhone || patientDoc?.phoneNumber || '-',
        branch: tr.branchName || 'Main Branch',
        doctorName: tr.doctor || tr.doctorName || tr.prescribedBy || patientDoc?.doctor || patientDoc?.doctorName || patientDoc?.assignDoctor || '-',
        source: tr.source || 'Walk-in',
        amount: (() => {
          let amt = Number(tr.amount) || 0;
          if (tr.type === 'nutrition') {
            return amt;
          }
          if (patientDoc && patientDoc.itemsPaid && patientDoc.itemsPaid.medicine !== undefined) {
            amt = Number(patientDoc.itemsPaid.medicine);
          } else {
            const isSplit = tr.paymentId && typeof tr.paymentId === 'string' && tr.paymentId.includes('SPLIT');
            const m = (tr.method || '-').toUpperCase();
            if (isSplit || m === 'SPLIT' || m === 'APP_SPLIT') {
              if (tr.itemsPaid) {
                const med = Number(tr.itemsPaid.medicine || 0);
                const diet = Number(tr.itemsPaid.dietPlan || 0);
                let other = 0;
                if (Array.isArray(tr.itemsPaid.otherFees)) {
                  other = tr.itemsPaid.otherFees.reduce((acc, f) => acc + Number(f.amount || 0), 0);
                }
                const tot = med + diet + other;
                if (tot > 0) amt = tot;
              }
            }
          }
          return amt;
        })(),
        method: (() => {
          let m = (tr.method || 'N/A').toUpperCase();
          const isSplit = tr.paymentId && typeof tr.paymentId === 'string' && tr.paymentId.includes('SPLIT');
          if (isSplit || m === 'SPLIT' || m === 'APP_SPLIT') return 'CASH/UPI';
          if (['ONLINE_RAZORPAY', 'ONLINE', 'APP', 'PHONEPE', 'GPAY', 'PAYTM', 'UPI'].includes(m)) return 'UPI';
          return m;
        })(),
        dateTime: fullDateTime,
        timestamp,
        status: 'PAID',
        duration: 0,
        itemsPaid: tr.type === 'nutrition' ? { dietPlan: Number(tr.amount) || 0 } : (tr.itemsPaid || null)
      });
    });

    // Medicine Forms
    filteredMedicineForms.forEach(form => {
      const patientDoc = form.patientId ? patients.find(p => p.id === form.patientId) : null;

      const d = parseD(form.createdAt || form.formDate);
      const k1 = `${form.patientId}_${d ? d.toDateString() : ''}`;
      const regId = form.registrationId || form.regId || form.regID || patientDoc?.registrationId || patientDoc?.regId || patientDoc?.regID || '-';
      const k2 = (regId !== '-') ? `${regId}_${d ? d.toDateString() : ''}` : null;

      const amt = Number(form.amountPaid) || 0;
      if (amt <= 0) return;

      if ((k1 && paidItemsMap.get(k1)?.med) || (k2 && paidItemsMap.get(k2)?.med)) return;

      const timestamp = d ? d.getTime() : 0;
      let fullDateTime = safeDateDisplay(form.createdAt || form.formDate) || 'N/A';

      list.push({
        id: `medform_${form.id || Math.random().toString(36).substring(7)}`,
        type: 'Consultation & Medicine Fee',
        regId: regId,
        patientName: form.patientName || patientDoc?.fullName || '-',
        phone: form.phone || patientDoc?.phone || '-',
        branch: form.branchName || 'Main Branch',
        doctorName: form.doctor || form.doctorName || patientDoc?.doctor || patientDoc?.doctorName || '-',
        source: patientDoc?.source || 'Walk-in',
        amount: Number(form.amountPaid) || 0,
        method: (form.paymentMethod || 'N/A').toUpperCase(),
        dateTime: fullDateTime,
        timestamp,
        status: 'PAID',
        duration: form.duration || 0,
        itemsPaid: { medicine: Number(form.amountPaid) || 0 }
      });
    });

    // Diet Plans (Nutrition Plans)
    filteredNutritionPlansForRevenue.forEach(plan => {
      const patientDoc = plan.patientId ? patients.find(p => p.id === plan.patientId) : null;

      const d = parseD(plan.paymentCollectedAt || plan.createdAt);
      const k1 = `${plan.patientId}_${d ? d.toDateString() : ''}`;
      const regId = plan.registrationId || plan.regId || plan.regID || patientDoc?.registrationId || patientDoc?.regId || patientDoc?.regID || '-';
      const k2 = (regId !== '-') ? `${regId}_${d ? d.toDateString() : ''}` : null;

      const amt = Number(plan.amountPaid || plan.amount) || 0;
      if (amt <= 0) return;

      if ((k1 && paidItemsMap.get(k1)?.diet) || (k2 && paidItemsMap.get(k2)?.diet)) return;
      if ((k1 && processedStandaloneDietPlans.has(k1)) || (k2 && processedStandaloneDietPlans.has(k2))) return;

      const timestamp = d ? d.getTime() : 0;
      let fullDateTime = safeDateDisplay(plan.paymentCollectedAt || plan.createdAt) || 'N/A';

      list.push({
        id: `dietplan_${plan.id || Math.random().toString(36).substring(7)}`,
        type: 'Diet Plan',
        regId: regId,
        patientName: plan.patientName || patientDoc?.fullName || '-',
        phone: plan.patientPhone || patientDoc?.phone || '-',
        branch: plan.branchName || 'Main Branch',
        doctorName: plan.doctorName || patientDoc?.doctor || patientDoc?.doctorName || '-',
        source: plan.source || plan.source || patientDoc?.source || 'Walk-in',
        amount: amt,
        method: (plan.paymentMethod || 'N/A').toUpperCase(),
        dateTime: fullDateTime,
        timestamp,
        status: 'PAID',
        duration: plan.duration || 0,
        itemsPaid: { dietPlan: amt }
      });
    });

    let finalTxList = list.filter(tr => Number(tr.amount) > 0);

    const groupedTx = new Map();
    finalTxList.forEach(tr => {
      let dateKey = 'unknown';
      if (tr.timestamp) {
        const d = new Date(tr.timestamp);
        dateKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      }

      let patientPhone = tr.phone && tr.phone !== '-' ? String(tr.phone).trim() : (tr.patientName ? String(tr.patientName).trim() : '-');
      let normalizedPhone = patientPhone;
      if (normalizedPhone.length >= 10 && !isNaN(normalizedPhone.slice(-10))) {
        normalizedPhone = normalizedPhone.slice(-10);
      }

      const key = `${normalizedPhone}_${dateKey}`;

      if (!groupedTx.has(key)) {
        groupedTx.set(key, {
          ...tr,
          methods: new Set([(tr.method || 'N/A').toUpperCase()]),
          types: new Set([tr.type]),
          itemsPaid: tr.itemsPaid ? { ...tr.itemsPaid } : null
        });
      } else {
        const existing = groupedTx.get(key);
        existing.amount += Number(tr.amount || 0);
        existing.methods.add((tr.method || 'N/A').toUpperCase());
        existing.types.add(tr.type);
        if (tr.itemsPaid) {
          existing.itemsPaid = existing.itemsPaid || {};
          if (tr.itemsPaid.consultation) existing.itemsPaid.consultation = (existing.itemsPaid.consultation || 0) + Number(tr.itemsPaid.consultation);
          if (tr.itemsPaid.medicine) existing.itemsPaid.medicine = (existing.itemsPaid.medicine || 0) + Number(tr.itemsPaid.medicine);
          if (tr.itemsPaid.dietPlan) existing.itemsPaid.dietPlan = (existing.itemsPaid.dietPlan || 0) + Number(tr.itemsPaid.dietPlan);
          if (Array.isArray(tr.itemsPaid.otherFees)) {
            existing.itemsPaid.otherFees = [...(existing.itemsPaid.otherFees || []), ...tr.itemsPaid.otherFees];
          }
        }
      }
    });

    finalTxList = Array.from(groupedTx.values()).map(tr => {
      const tSet = tr.types;
      let combinedType = Array.from(tSet).join(' / ');
      if (tSet.has('Consultation') && tSet.has('Diet Plan')) combinedType = 'Consultation / Diet Plan';
      if (tSet.has('Consultation & Medicine Fee') && tSet.has('Diet Plan')) combinedType = 'Consultation & Medicine Fee / Diet Plan';
      if (tSet.has('Medicine Fee') && tSet.has('Diet Plan')) combinedType = 'Medicine Fee / Diet Plan';
      if (tSet.has('Consultation') && tSet.has('Medicine Fee') && tSet.has('Diet Plan')) combinedType = 'Consultation & Medicine Fee / Diet Plan';
      if (tSet.has('Consultation') && tSet.has('Consultation & Medicine Fee')) combinedType = 'Consultation & Medicine Fee';

      const methodsArr = Array.from(tr.methods).filter(m => m !== 'N/A');
      return {
        ...tr,
        type: combinedType,
        method: methodsArr.length > 0 ? methodsArr.join(' + ') : 'N/A'
      };
    });

    return finalTxList.sort((a, b) => b.timestamp - a.timestamp);
  }, [filteredRevenuePatients, filteredPharmacyTransactions, filteredMedicineForms, filteredNutritionPlansForRevenue, patients]);

  const pendingData = useMemo(() => {
    const pMap = {};
    const d = new Date();
    const currentMonth = d.getMonth();
    const currentYear = d.getFullYear();

    const normalizeBranchName = (val) => {
      if (!val) return 'Main Branch';
      const str = val.toLowerCase().trim();
      if (str.includes('kphb')) return 'KPHB Branch';
      if (str.includes('chnr') || str.includes('chandanagar') || str.includes('chandnagar')) return 'Chandanagar Branch';
      if (str.includes('dsnr') || str.includes('dilsukhnagar') || str.includes('dilshuknagar')) return 'Dilshuknagar Branch';
      if (str.includes('nallagandla')) return 'Nallagandla Branch';
      return val.trim();
    };

    pendingRecordsRaw.forEach(item => {
      const pAmt = Number(item.pendingAmount || 0);
      if (pAmt > 0) {
        const bName = normalizeBranchName(item.branchName);
        if (!pMap[bName]) {
          pMap[bName] = { name: bName, count: 0, totalPending: 0, thisMonthPending: 0, uniquePats: new Set() };
        }
        pMap[bName].totalPending += pAmt;

        let patId = item.id;
        if (patId) pMap[bName].uniquePats.add(patId);

        const dateRaw = item.paymentCollectedAt || item.appointmentDate || item.createdAt || item.dateString;
        let dt = parseAnyDateObj(dateRaw);
        if (dt && dt.getMonth() === currentMonth && dt.getFullYear() === currentYear) {
          pMap[bName].thisMonthPending += pAmt;
        }
      }
    });

    return Object.values(pMap).map(p => ({
      name: p.name,
      count: p.uniquePats.size || 1,
      totalPending: p.totalPending,
      thisMonthPending: p.thisMonthPending
    })).sort((a, b) => b.totalPending - a.totalPending);
  }, [pendingRecordsRaw]);

  const filteredHistory = allHistoryTransactions;

  // Derived Stats
  const grandTotalCount = filteredHistory.length;
  const grandTotalAmount = filteredHistory.reduce((sum, tr) => sum + Number(tr.amount || 0), 0);
  const grandCash = filteredHistory.filter(t => t.method === 'CASH').reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const grandUpi = filteredHistory.filter(t => {
    const m = (t.method || '').toUpperCase();
    return ['UPI', 'PHONEPE', 'GPAY', 'SPLIT', 'CASH/UPI', 'ONLINE_RAZORPAY', 'ONLINE', 'APP'].includes(m);
  }).reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const grandCard = filteredHistory.filter(t => (t.method || '').toUpperCase() === 'CARD').reduce((sum, t) => sum + Number(t.amount || 0), 0);

  // Exact matching split logic
  const { splitCons, splitConsMed, splitDiet } = useMemo(() => {
    let splitCons = 0, splitConsMed = 0, splitDiet = 0;
    filteredHistory.forEach(t => {
      if (t.itemsPaid) {
        splitCons += Number(t.itemsPaid.consultation || 0);
        splitConsMed += Number(t.itemsPaid.medicine || 0);
        splitDiet += Number(t.itemsPaid.dietPlan || 0);
      } else {
        if (t.type === 'Consultation') splitCons += Number(t.amount || 0);
        else if (t.type === 'Consultation & Medicine Fee' || t.type === 'Medicine Fee' || t.type === 'Pharmacy' || t.type === 'Medicine') splitConsMed += Number(t.amount || 0);
        else if (t.type === 'Diet Plan') splitDiet += Number(t.amount || 0);
      }
    });
    return { splitCons, splitConsMed, splitDiet };
  }, [filteredHistory]);

  // Pagination
  const totalPages = Math.ceil(filteredHistory.length / rowsPerPage) || 1;
  const indexOfFirstAllTx = (currentPage - 1) * rowsPerPage;
  const indexOfLastAllTx = currentPage * rowsPerPage;
  const currentList = useMemo(() => {
    return filteredHistory.slice(indexOfFirstAllTx, indexOfLastAllTx);
  }, [filteredHistory, indexOfFirstAllTx, indexOfLastAllTx]);

  const handleResetFilters = () => {
    setRevenueSearch('');
    setRevenueBranchId('all');
    setRevenueDate('');
    setRevenueYear('all');
    setRevenueMonth('all');
    setRevenueSource('all');
    setRevenueMethod('all');
    setRevenueSplitType('all');
    setRevenueAmountRange('all');
    setRevenueDoctor('all');
    setCurrentPage(1);
  };

  const handleExportToExcel = () => {
    if (filteredHistory.length === 0) {
      alert("No data available to export.");
      return;
    }
    const headers = ["S.N.O", "Reg ID", "Patient Name", "Phone", "Branch", "Doctor Treated", "Revenue Split", "Source", "Amount", "Method", "Date / Time", "Status"];
    const rows = filteredHistory.map((tx, index) => {
      const sno = index + 1;
      const regId = tx.regId || "-";
      const name = tx.patientName || "-";
      const phone = tx.phone || "-";
      const branch = tx.branch || "-";
      const doctor = tx.doctorName || "-";
      const split = tx.type || "-";
      const source = tx.source || "-";
      const amount = tx.amount || 0;
      const method = tx.method || "-";
      const dateTime = tx.dateTime || "-";
      const status = tx.status || "-";
      return [
        sno,
        `"${regId.replace(/"/g, '""')}"`,
        `"${name.replace(/"/g, '""')}"`,
        `"${phone.replace(/"/g, '""')}"`,
        `"${branch.replace(/"/g, '""')}"`,
        `"${doctor.replace(/"/g, '""')}"`,
        `"${split.replace(/"/g, '""')}"`,
        `"${source.replace(/"/g, '""')}"`,
        amount,
        `"${method.replace(/"/g, '""')}"`,
        `"${dateTime.replace(/"/g, '""')}"`,
        `"${status.replace(/"/g, '""')}"`
      ];
    });
    const csvContent = [headers.join(","), ...rows.map(r => r.join(","))].join("\n");
    const blob = new Blob(["\uFEFF" + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    const dateSuffix = revenueDate ? revenueDate : (revenueYear !== 'all' ? `${revenueYear}_${revenueMonth}` : 'all_time');
    link.setAttribute("download", `hr_revenue_report_${dateSuffix}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (loading) {
    return <div style={{ padding: '20px', color: 'var(--text-muted)' }}>Loading revenue data...</div>;
  }

  return (
    <div className="fade-in">
      <div className="flex-between" style={{ marginBottom: '32px' }}>
        <div>
          <h2>Total Revenue Dashboard</h2>
          <p style={{ color: 'var(--text-muted)' }}>Track all consultation, pharmacy, and medicine fees collected across branches</p>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', marginBottom: '24px' }}>
        <div className="glass-panel" style={{ padding: '16px', borderLeft: '4px solid var(--primary-color)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem', fontWeight: 600 }}>Grand Total Revenue</span>
          <span style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--primary-color)' }}>₹{grandTotalAmount.toLocaleString('en-IN')}</span>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-main)', fontWeight: 600 }}>{grandTotalCount} Transactions</span>
        </div>

        <div className="glass-panel" style={{ padding: '16px', borderLeft: '4px solid #f59e0b', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem', fontWeight: 600 }}>Total By Mode</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.85rem' }}>
            <div className="flex-between"><span>Cash</span> <strong style={{ color: '#f59e0b' }}>₹{grandCash.toLocaleString('en-IN')}</strong></div>
            <div className="flex-between"><span>UPI</span> <strong style={{ color: '#0ea5e9' }}>₹{grandUpi.toLocaleString('en-IN')}</strong></div>
            <div className="flex-between"><span>Card</span> <strong style={{ color: '#10b981' }}>₹{grandCard.toLocaleString('en-IN')}</strong></div>
          </div>
        </div>

        <div className="glass-panel" style={{ padding: '16px', borderLeft: '4px solid #8b5cf6', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem', fontWeight: 600 }}>Revenue Split</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.85rem' }}>
            <div className="flex-between"><span>Consultation</span> <strong style={{ color: '#8b5cf6' }}>₹{splitCons.toLocaleString('en-IN')}</strong></div>
            <div className="flex-between"><span>Consultation & Medicine Fee</span> <strong style={{ color: '#14b8a6' }}>₹{splitConsMed.toLocaleString('en-IN')}</strong></div>
            <div className="flex-between"><span>Diet Plan</span> <strong style={{ color: '#f43f5e' }}>₹{splitDiet.toLocaleString('en-IN')}</strong></div>
          </div>
        </div>
      </div>

      <div className="glass-panel" style={{ padding: '24px', marginBottom: '24px' }}>
        <h3 style={{ fontSize: '1.1rem', fontWeight: 'bold', marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Activity size={18} color="#ef4444" /> Pay Later & Pending Amounts (By Branch)
        </h3>
        <div className="table-container" style={{ border: '1px solid var(--border-color)', borderRadius: '8px', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
            <thead style={{ backgroundColor: 'var(--bg-dark)', color: 'var(--text-muted)' }}>
              <tr>
                <th style={{ padding: '12px 16px' }}>Branch</th>
                <th style={{ padding: '12px 16px', textAlign: 'center' }}>Total Patients</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Total Pay Later (All Time)</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Pay Later (This Month)</th>
              </tr>
            </thead>
            <tbody>
              {pendingData.length === 0 ? (
                <tr><td colSpan="4" style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)' }}>No pending amounts found.</td></tr>
              ) : (
                pendingData.map((p, idx) => (
                  <tr key={idx} style={{ borderBottom: '1px solid var(--border-color)' }}>
                    <td style={{ padding: '12px 16px', fontWeight: 'bold' }}>{p.name}</td>
                    <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                      <span style={{ backgroundColor: 'rgba(6, 182, 212, 0.1)', color: '#06b6d4', padding: '2px 8px', borderRadius: '12px', fontWeight: 'bold' }}>
                        {p.count} Patients
                      </span>
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'right', fontWeight: 'bold', color: '#ef4444' }}>
                      ₹{p.totalPending.toLocaleString('en-IN')}
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'right', fontWeight: 'bold', color: '#f59e0b' }}>
                      ₹{p.thisMonthPending.toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="glass-panel" style={{ padding: '16px', marginBottom: '20px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '12px', alignItems: 'flex-end' }}>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label" style={{ fontSize: '0.75rem' }}>Search Patient</label>
          <input
            type="text"
            placeholder="Name or phone..."
            className="glass-input"
            value={revenueSearch}
            onChange={(e) => { setRevenueSearch(e.target.value); setCurrentPage(1); }}
            style={{ fontSize: '0.85rem', padding: '8px 12px' }}
          />
        </div>

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label" style={{ fontSize: '0.75rem' }}>Filter Branch</label>
          <select
            className="glass-input"
            value={revenueBranchId}
            onChange={(e) => { setRevenueBranchId(e.target.value); setCurrentPage(1); }}
            style={{ background: 'var(--bg-dark)', fontSize: '0.85rem', padding: '8px 12px' }}
          >
            <option value="all">All Branches</option>
            {branches.map(branch => (
              <option key={branch.id} value={branch.id}>{branch.name}</option>
            ))}
          </select>
        </div>

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label" style={{ fontSize: '0.75rem' }}>Filter by Date</label>
          <input
            type="date"
            className="glass-input"
            value={revenueDate}
            onChange={(e) => { setRevenueDate(e.target.value); setRevenueYear('all'); setRevenueMonth('all'); setCurrentPage(1); }}
            onClick={(e) => e.target.showPicker && e.target.showPicker()}
            style={{ colorScheme: 'dark', fontSize: '0.85rem', padding: '8px 12px', cursor: 'pointer' }}
          />
        </div>

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label" style={{ fontSize: '0.75rem' }}>Filter by Year</label>
          <select
            className="glass-input"
            value={revenueYear}
            onChange={(e) => { setRevenueYear(e.target.value); setRevenueDate(''); setCurrentPage(1); }}
            style={{ background: 'var(--bg-dark)', fontSize: '0.85rem', padding: '8px 12px' }}
          >
            <option value="all">All Years</option>
            <option value="2026">2026</option>
            <option value="2025">2025</option>
            <option value="2024">2024</option>
            <option value="2023">2023</option>
          </select>
        </div>

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label" style={{ fontSize: '0.75rem' }}>Filter by Month</label>
          <select
            className="glass-input"
            value={revenueMonth}
            onChange={(e) => { setRevenueMonth(e.target.value); setRevenueDate(''); if (revenueYear === 'all') setRevenueYear(new Date().getFullYear().toString()); setCurrentPage(1); }}
            style={{ background: 'var(--bg-dark)', fontSize: '0.85rem', padding: '8px 12px' }}
          >
            <option value="all">All Months</option>
            <option value="1">January</option>
            <option value="2">February</option>
            <option value="3">March</option>
            <option value="4">April</option>
            <option value="5">May</option>
            <option value="6">June</option>
            <option value="7">July</option>
            <option value="8">August</option>
            <option value="9">September</option>
            <option value="10">October</option>
            <option value="11">November</option>
            <option value="12">December</option>
          </select>
        </div>

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label" style={{ fontSize: '0.75rem' }}>Doctor</label>
          <select
            className="glass-input"
            value={revenueDoctor}
            onChange={(e) => { setRevenueDoctor(e.target.value); setCurrentPage(1); }}
            style={{ background: 'var(--bg-dark)', fontSize: '0.85rem', padding: '8px 12px' }}
          >
            <option value="all">All Doctors</option>
            <option value="Prashanth">Prashanth</option>
            <option value="Jobeadh Parveez">Jobeadh Parveez</option>
            <option value="Dr. Padma Priya">Dr. Padma Priya</option>
            <option value="Rama Krishna">Rama Krishna</option>
          </select>
        </div>

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label" style={{ fontSize: '0.75rem' }}>Patient Source</label>
          <select
            className="glass-input"
            value={revenueSource}
            onChange={(e) => { setRevenueSource(e.target.value); setCurrentPage(1); }}
            style={{ background: 'var(--bg-dark)', fontSize: '0.85rem', padding: '8px 12px' }}
          >
            <option value="all">All Sources</option>
            <option value="Walk-in">Walk-in</option>
            <option value="Instagram">Instagram</option>
            <option value="Facebook">Facebook</option>
            <option value="Website">Website</option>
            <option value="Google">Google</option>
            <option value="Online">Online</option>
            <option value="Practo">Practo</option>
            <option value="Referral">Referral</option>
            <option value="Youtube">Youtube</option>
          </select>
        </div>

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label" style={{ fontSize: '0.75rem' }}>Payment Mode</label>
          <select
            className="glass-input"
            value={revenueMethod}
            onChange={(e) => { setRevenueMethod(e.target.value); setCurrentPage(1); }}
            style={{ background: 'var(--bg-dark)', fontSize: '0.85rem', padding: '8px 12px' }}
          >
            <option value="all">All Modes</option>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
          </select>
        </div>

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label" style={{ fontSize: '0.75rem' }}>Revenue Split</label>
          <select
            className="glass-input"
            value={revenueSplitType}
            onChange={(e) => { setRevenueSplitType(e.target.value); setCurrentPage(1); }}
            style={{ background: 'var(--bg-dark)', fontSize: '0.85rem', padding: '8px 12px' }}
          >
            <option value="all">All Types</option>
            <option value="Consultation">Consultation</option>
            <option value="Consultation & Medicine Fee">Consultation & Medicine Fee</option>
            <option value="Diet Plan">Diet Plan</option>
          </select>
        </div>

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label" style={{ fontSize: '0.75rem' }}>Amount Range</label>
          <select
            className="glass-input"
            value={revenueAmountRange}
            onChange={(e) => { setRevenueAmountRange(e.target.value); setCurrentPage(1); }}
            style={{ background: 'var(--bg-dark)', fontSize: '0.85rem', padding: '8px 12px' }}
          >
            <option value="all">All Amounts</option>
            <option value="500-1000">500-1000</option>
            <option value="1000-2000">1000-2000</option>
            <option value="2000-3000">2000-3000</option>
            <option value="3000-4000">3000-4000</option>
            <option value="4000-5000">4000-5000</option>
            <option value="5000+">5000+</option>
          </select>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button onClick={handleResetFilters} className="btn-secondary" style={{ flex: 1, padding: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', fontSize: '0.85rem' }}>
            <RotateCcw size={14} /> Reset
          </button>
          <button onClick={handleExportToExcel} className="btn-primary" style={{ flex: 1, padding: '8px', background: '#10b981', borderColor: '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', fontSize: '0.85rem' }}>
            <ExternalLink size={14} /> Export
          </button>
        </div>
      </div>

      <div className="table-container glass-panel">
        <table>
          <thead>
            <tr>
              <th>S.N.O</th>
              <th>Reg ID</th>
              <th>Patient Name</th>
              <th>Phone</th>
              <th>Branch</th>
              <th>Doctor Treated</th>
              <th>Revenue Split</th>
              <th>Source</th>
              <th>Amount</th>
              <th>Method</th>
              <th>Date / Time</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {currentList.length === 0 ? (
              <tr><td colSpan="12" style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)' }}>No transactions found.</td></tr>
            ) : currentList.map((tx, idx) => (
              <tr key={tx.id}>
                <td>{indexOfFirstAllTx + idx + 1}</td>
                <td style={{ color: 'var(--primary-color)', fontWeight: '600' }}>{tx.regId}</td>
                <td style={{ fontWeight: 500 }}>{tx.patientName}</td>
                <td>{tx.phone}</td>
                <td><span className="badge" style={{ background: 'rgba(37, 142, 200, 0.1)', color: '#0ea5e9' }}>{tx.branch}</span></td>
                <td>{tx.doctorName}</td>
                <td><span className="badge" style={{ background: 'rgba(236, 72, 153, 0.1)', color: '#ec4899' }}>{tx.type}</span></td>
                <td><span className="badge" style={{ background: 'rgba(139, 92, 246, 0.1)', color: '#8b5cf6' }}>{tx.source}</span></td>
                <td style={{ fontWeight: 'bold' }}>₹{tx.amount}</td>
                <td>
                  <span className="badge" style={{
                    background: tx.method === 'CASH' ? 'rgba(245, 158, 11, 0.1)' :
                      tx.method === 'UPI' ? 'rgba(14, 165, 233, 0.1)' : 'rgba(16, 185, 129, 0.1)',
                    color: tx.method === 'CASH' ? '#f59e0b' :
                      tx.method === 'UPI' ? '#0ea5e9' : '#10b981'
                  }}>
                    {tx.method}
                  </span>
                </td>
                <td>{tx.dateTime}</td>
                <td>
                  <span className="badge" style={{
                    background: tx.status === 'PAID' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                    color: tx.status === 'PAID' ? '#10b981' : '#ef4444'
                  }}>
                    {tx.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {filteredHistory.length > 0 && (
        <div className="pagination-container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px', flexWrap: 'wrap', gap: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Rows per page:</span>
            <select
              className="glass-input"
              style={{ padding: '4px 8px', width: 'auto', fontSize: '0.85rem' }}
              value={rowsPerPage}
              onChange={(e) => {
                setRowsPerPage(Number(e.target.value));
                setCurrentPage(1);
              }}
            >
              <option value="10">10</option>
              <option value="25">25</option>
              <option value="50">50</option>
              <option value="75">75</option>
            </select>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              Showing {indexOfFirstAllTx + 1} to {Math.min(indexOfLastAllTx, filteredHistory.length)} of {filteredHistory.length} entries
            </span>
          </div>

          <div className="pagination-controls" style={{ display: 'flex', gap: '8px' }}>
            <button
              className="btn-secondary"
              onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
              disabled={currentPage === 1}
              style={{ padding: '6px 12px', fontSize: '0.85rem' }}
            >
              Previous
            </button>
            <span style={{ display: 'flex', alignItems: 'center', padding: '0 8px', fontSize: '0.85rem', fontWeight: 600 }}>
              Page {currentPage} of {totalPages}
            </span>
            <button
              className="btn-secondary"
              onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
              disabled={currentPage === totalPages}
              style={{ padding: '6px 12px', fontSize: '0.85rem' }}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default HRTotalRevenue;
