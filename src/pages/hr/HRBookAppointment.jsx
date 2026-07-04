import { useState, useEffect, useRef } from 'react';
import { db, auth } from '../../firebase';
import {
  collection, query, where, getDocs, addDoc, updateDoc, doc, serverTimestamp, setDoc
} from 'firebase/firestore';
import {
  User, Phone, Mail, Megaphone, Stethoscope, BookOpen,
  Calendar, Building2, Search, X, UserSearch, CalendarPlus,
  Clock, CheckCircle, ChevronDown
} from 'lucide-react';

const DOCTOR_SCHEDULES = {
  'Dr. Prashanth K Vaidya': {
    branches: ['KPHB', 'Chandnagar', 'Nallagandla'],
    timings: [
      { branch: 'KPHB', dayOfWeek: [1, 3, 5, 6], intervals: [['12:30', '14:00'], ['17:00', '19:00']] },
      { branch: 'Chandnagar', dayOfWeek: [1, 3, 5, 6], intervals: [['10:00', '12:00'], ['19:30', '21:00']] },
      { branch: 'Chandnagar', dayOfWeek: [0], intervals: [['11:00', '13:00']] },
      { branch: 'Nallagandla', dayOfWeek: [4], intervals: [['11:00', '13:00'], ['18:00', '20:00']] },
      { branch: 'Nallagandla', dayOfWeek: [0], intervals: [['18:00', '20:00']] }
    ]
  },
  'Dr. CH. Rama Krishna': {
    branches: ['Dilshuknagar', 'Nallagandla'],
    timings: [
      { branch: 'Dilshuknagar', dayOfWeek: [0, 1, 2, 3, 4], intervals: [['10:00', '14:00'], ['17:00', '20:00']] },
      { branch: 'Nallagandla', dayOfWeek: [5, 6], intervals: [['10:00', '20:00']] }
    ]
  },
  'Dr. Jobedah Parveez': {
    branches: ['Nallagandla', 'KPHB'],
    timings: [
      { branch: 'Nallagandla', dayOfWeek: [1], intervals: [['11:00', '13:00'], ['18:00', '19:30']] },
      { branch: 'KPHB', dayOfWeek: [2, 3, 5], intervals: [['12:30', '14:00']] },
      { branch: 'KPHB', dayOfWeek: [6], intervals: [['12:30', '14:00'], ['17:00', '19:00']] }
    ]
  },
  'Dr. Padma Priya': {
    branches: ['Nallagandla', 'Chandnagar'],
    timings: [
      { branch: 'Nallagandla', dayOfWeek: [2, 3], intervals: [['10:00', '20:00']] },
      { branch: 'Nallagandla', dayOfWeek: [0], intervals: [['10:00', '17:00']] },
      { branch: 'Chandnagar', dayOfWeek: [1, 5], intervals: [['12:00', '20:00']] },
      { branch: 'Chandnagar', dayOfWeek: [0], intervals: [['17:30', '20:00']] },
      { branch: 'Chandnagar', dayOfWeek: [4], intervals: [['10:00', '20:00']] }
    ]
  }
};

const generateRegistrationId = async (branchName) => {
  try {
    const cleanBranch = (branchName || 'GEN').replace(/\s*branch\s*/i, '').slice(0, 3).toUpperCase();
    const ts = Date.now().toString().slice(-4);
    const rand = Math.floor(Math.random() * 900) + 100;
    return `SPH-${cleanBranch}-${ts}${rand}`;
  } catch (e) {
    return `SPH-GEN-${Math.floor(Math.random() * 1000000)}`;
  }
};

const normalizeBranchName = (name) => {
  if (!name) return '';
  const str = name.toLowerCase().replace(/\s*branch\s*/i, '').replace(/[^a-z0-9]/g, '').trim();
  if (str.includes('kphb')) return 'kphb';
  if (str.includes('chnr') || str.includes('chandanagar') || str.includes('chandnagar')) return 'chandnagar';
  if (str.includes('dsnr') || str.includes('dilsukhnagar') || str.includes('dilshuknagar')) return 'dilsukhnagar';
  if (str.includes('nallagandla')) return 'nallagandla';
  return str;
};

const getDoctorSchedulesAndTimings = (doctorName, doctorObj) => {
  if (doctorObj && doctorObj.timings && Array.isArray(doctorObj.timings) && doctorObj.timings.length > 0) {
    return doctorObj.timings;
  }
  if (!doctorName) return [];
  const cleanName = doctorName.toLowerCase().replace('dr. ', '').replace('dr ', '').trim();
  for (const [key, value] of Object.entries(DOCTOR_SCHEDULES)) {
    if (key.toLowerCase().replace('dr. ', '').replace('dr ', '').trim() === cleanName) {
      return value.timings;
    }
  }
  const defaultBranches = ['KPHB', 'Chandnagar', 'Nallagandla', 'Dilshuknagar'];
  return defaultBranches.map(brName => ({
    branch: brName,
    dayOfWeek: [0, 1, 2, 3, 4, 5, 6],
    intervals: [['10:00', '14:00'], ['17:00', '20:00']]
  }));
};

const generateSlotsForSelected = (doctorName, doctorObj, branchName, dateString) => {
  if (!doctorName || !branchName || !dateString) return [];
  const dateParts = dateString.split('-');
  if (dateParts.length !== 3) return [];
  const date = new Date(parseInt(dateParts[0], 10), parseInt(dateParts[1], 10) - 1, parseInt(dateParts[2], 10));
  const day = date.getDay();
  const timings = getDoctorSchedulesAndTimings(doctorName, doctorObj);

  const dayTimings = [];
  (timings || []).forEach(t => {
    if (normalizeBranchName(t.branch) !== normalizeBranchName(branchName)) return;
    if (t.daySchedule) {
      const ivs = t.daySchedule[day] || t.daySchedule[String(day)] || [];
      if (ivs.length > 0) {
        dayTimings.push({ intervals: ivs });
      }
    } else if (t.dayOfWeek && t.dayOfWeek.includes(day)) {
      dayTimings.push({ intervals: t.intervals || [] });
    }
  });

  if (dayTimings.length === 0) return [];
  const slots = [];
  dayTimings.forEach(t => {
    (t.intervals || []).forEach(iv => {
      const startStr = Array.isArray(iv) ? iv[0] : (iv ? iv.start : '');
      const endStr = Array.isArray(iv) ? iv[1] : (iv ? iv.end : '');
      if (!startStr || !endStr) return;
      const [startHour, startMin] = startStr.split(':').map(Number);
      const [endHour, endMin] = endStr.split(':').map(Number);
      let currentHour = startHour;
      let currentMin = startMin;
      while (currentHour < endHour || (currentHour === endHour && currentMin < endMin)) {
        const period = currentHour >= 12 ? 'PM' : 'AM';
        const displayHour = currentHour > 12 ? currentHour - 12 : (currentHour === 0 ? 12 : currentHour);
        const formattedTime = `${displayHour.toString().padStart(2, '0')}:${currentMin.toString().padStart(2, '0')} ${period}`;
        slots.push(formattedTime);
        currentMin += 15;
        if (currentMin >= 60) {
          currentHour += Math.floor(currentMin / 60);
          currentMin = currentMin % 60;
        }
      }
    });
  });
  return slots;
};

const CustomSelect = ({ value, onChange, options, disabled, placeholder }) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div ref={containerRef} style={{ position: 'relative', flex: 1, height: '100%' }}>
      <div
        onClick={() => !disabled && setIsOpen(!isOpen)}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          height: '100%', cursor: disabled ? 'not-allowed' : 'pointer',
          padding: '0 0 0 10px', fontSize: '0.85rem', color: disabled ? '#94a3b8' : 'var(--text-main)',
          userSelect: 'none'
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {value ? options.find(o => o.value === value)?.label || value : placeholder}
        </span>
        <ChevronDown size={14} color="var(--text-muted)" style={{ transition: 'transform 0.2s', transform: isOpen ? 'rotate(180deg)' : 'none', flexShrink: 0 }} />
      </div>

      {isOpen && !disabled && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0,
          backgroundColor: '#fff', borderRadius: '12px', border: '1px solid var(--border-color)',
          boxShadow: '0 10px 25px rgba(0,0,0,0.1)', zIndex: 100, maxHeight: '200px', overflowY: 'auto',
          padding: '6px'
        }}>
          {options.map(opt => (
            <div
              key={opt.value}
              onClick={() => { onChange(opt.value); setIsOpen(false); }}
              style={{
                padding: '10px 14px', borderRadius: '8px', fontSize: '0.85rem',
                cursor: 'pointer', backgroundColor: value === opt.value ? 'rgba(168,206,58,0.1)' : 'transparent',
                color: value === opt.value ? 'var(--primary-color)' : 'var(--text-main)',
                fontWeight: value === opt.value ? '700' : '500',
                transition: 'all 0.2s'
              }}
              onMouseEnter={(e) => { if (value !== opt.value) e.currentTarget.style.backgroundColor = '#f8fafc'; }}
              onMouseLeave={(e) => { if (value !== opt.value) e.currentTarget.style.backgroundColor = 'transparent'; }}
            >
              {opt.label}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default function HRBookAppointment() {
  const [doctors, setDoctors] = useState([]);
  const [branches, setBranches] = useState([]);
  const [globalSearchText, setGlobalSearchText] = useState('');
  const [globalSearchResults, setGlobalSearchResults] = useState([]);
  const [isSearchingGlobal, setIsSearchingGlobal] = useState(false);
  const [availableSlots, setAvailableSlots] = useState([]);
  const [showBookingSuccess, setShowBookingSuccess] = useState(false);
  const [bookedPatientInfo, setBookedPatientInfo] = useState(null);

  const [patientForm, setPatientForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    source: 'Walk-in',
    modeOfConsultation: 'In-Clinic',
    subject: '',
    branch: '',
    doctor: '',
    appointmentDate: '',
    appointmentTime: '',
    patientId: '',
    registrationId: ''
  });

  useEffect(() => {
    // Load Doctors
    const qDocs = query(collection(db, 'users'), where('role', '==', 'doctor'));
    getDocs(qDocs).then(snap => {
      const list = [];
      snap.forEach(d => list.push({ id: d.id, ...d.data() }));
      setDoctors(list);
    });

    // Load Branches
    const qBranches = query(collection(db, 'users'), where('role', '==', 'branch'));
    getDocs(qBranches).then(snap => {
      const list = [];
      snap.forEach(d => list.push({ id: d.id, ...d.data() }));
      setBranches(list);
    });
  }, []);

  useEffect(() => {
    let isMounted = true;
    const fetchSlots = async () => {
      if (patientForm.doctor && patientForm.branch && patientForm.appointmentDate) {
        const selectedDoc = doctors.find(d => d.name === patientForm.doctor);
        let slots = generateSlotsForSelected(patientForm.doctor, selectedDoc, patientForm.branch, patientForm.appointmentDate);
        
        try {
          const doctorId = selectedDoc?.id || patientForm.doctor;
          const targetBranch = normalizeBranchName(patientForm.branch);
          const qExtra = query(
            collection(db, 'extra_slots'),
            where('doctorId', '==', doctorId),
            where('dateString', '==', patientForm.appointmentDate)
          );
          const snap = await getDocs(qExtra);
          let extra = [];
          snap.forEach(d => {
            const dbBranch = normalizeBranchName(d.data().branchName || d.data().branchId);
            if (dbBranch === targetBranch && d.data().slots) {
              extra = [...extra, ...d.data().slots];
            }
          });
          slots = [...new Set([...slots, ...extra])];
          
          slots.sort((a, b) => {
            const parseToMin = (t) => {
              const m = t.match(/(\d+):(\d+)\s*(AM|PM)/i);
              if (!m) return 0;
              let h = parseInt(m[1], 10), min = parseInt(m[2], 10);
              if (m[3].toUpperCase() === 'PM' && h < 12) h += 12;
              if (m[3].toUpperCase() === 'AM' && h === 12) h = 0;
              return h * 60 + min;
            };
            return parseToMin(a) - parseToMin(b);
          });
        } catch(e) { console.error(e); }
        
        if (isMounted) setAvailableSlots(slots);
      } else {
        if (isMounted) setAvailableSlots([]);
      }
    };
    fetchSlots();
    return () => { isMounted = false; };
  }, [patientForm.doctor, patientForm.branch, patientForm.appointmentDate, doctors]);

  const handleSearchPatient = async (e) => {
    const text = e.target.value;
    setGlobalSearchText(text);
    if (!text.trim()) {
      setGlobalSearchResults([]);
      return;
    }
    setIsSearchingGlobal(true);
    try {
      const qPat = query(collection(db, 'allpatients'));
      const snap = await getDocs(qPat);
      const list = [];
      snap.forEach(d => {
        const item = d.data();
        const matches = (item.fullName || '').toLowerCase().includes(text.toLowerCase()) ||
          (item.phone || '').includes(text) ||
          (item.registrationId || item.regId || '').toLowerCase().includes(text.toLowerCase());
        if (matches) {
          list.push({ id: d.id, ...item });
        }
      });
      setGlobalSearchResults(list.slice(0, 10));
    } catch (err) {
      console.warn("Search error:", err);
    } finally {
      setIsSearchingGlobal(false);
    }
  };

  const handleRegisterPatient = async (e) => {
    e.preventDefault();
    if (!patientForm.fullName || !patientForm.phone || !patientForm.doctor || !patientForm.appointmentDate || !patientForm.appointmentTime) {
      alert('Please fill out Name, Phone, Doctor, Appointment Date, and select an Available Time Slot.');
      return;
    }

    try {
      const formatToAppDate = (htmlDateStr) => {
        if (!htmlDateStr) return '';
        const parts = htmlDateStr.split('-');
        if (parts.length === 3) {
          return `${parts[2]}/${parts[1]}/${parts[0]}`;
        }
        return htmlDateStr;
      };

      const finalAppDate = formatToAppDate(patientForm.appointmentDate);
      const cleanPhone = patientForm.phone.replace(/\D/g, '').slice(-10);
      const regId = patientForm.registrationId || await generateRegistrationId(patientForm.branch);

      const selectedDocObj = doctors.find(d => d.name === patientForm.doctor);
      const doctorId = selectedDocObj ? selectedDocObj.id : '';
      const specialty = selectedDocObj?.specialty || 'Homeopathic Physician';
      const doctorImage = selectedDocObj?.image || '';

      const apptDateObj = new Date(patientForm.appointmentDate);
      const dateISO = apptDateObj.toISOString();
      const dateString = dateISO.split('T')[0];

      // Check if patient has active treatment duration
      let inDuration = false;
      let durEnd = null;
      let durStart = null;
      let prescriptionDuration = '';
      if (patientForm.patientId) {
        const pRef = doc(db, 'allpatients', patientForm.patientId);
        const pSnap = await getDocs(query(collection(db, 'allpatients')));
        pSnap.forEach(d => {
          if (d.id === patientForm.patientId) {
            const data = d.data();
            const medicationDurationEnd = data.medicationDurationEnd;
            if (medicationDurationEnd && new Date(medicationDurationEnd) > new Date()) {
              inDuration = true;
              durEnd = medicationDurationEnd;
              durStart = data.medicationDurationStart || null;
              prescriptionDuration = data.prescriptionDuration || '';
            }
          }
        });
      }

      const apptId = doc(collection(db, 'allpatients')).id;

      // 1. Create walk-in patient document in allpatients
      await setDoc(doc(db, 'allpatients', apptId), {
        id: apptId,
        patientId: apptId,
        patientName: patientForm.fullName,
        fullName: patientForm.fullName,
        phone: cleanPhone,
        patientPhone: cleanPhone,
        email: patientForm.email,
        age: '',
        gender: '',
        
        branchId: patientForm.branch || 'KPHB',
        branchName: `${patientForm.branch || 'KPHB'} Branch`,
        
        doctorId: doctorId,
        doctorName: patientForm.doctor,
        doctor: patientForm.doctor,
        specialty: specialty,
        doctorImage: doctorImage,
        
        date: dateISO,
        dateString: dateString,
        appointmentDate: finalAppDate,
        
        timeSlot: patientForm.appointmentTime,
        appointmentTime: patientForm.appointmentTime,
        
        subject: patientForm.subject,
        symptoms: patientForm.subject,
        complaint: patientForm.subject,
        
        registeredBy: auth.currentUser?.displayName || auth.currentUser?.email || 'HR Portal',
        status: 'waiting',
        paymentStatus: inDuration ? 'paid' : 'pending',
        paymentId: inDuration ? 'IN_DURATION_FREE' : 'WALKIN_PENDING',
        consultationFee: inDuration ? 0 : '',
        isInDuration: inDuration,
        medicationDurationEnd: durEnd,
        medicationDurationStart: durStart,
        prescriptionDuration: prescriptionDuration,
        registrationId: regId,
        rewardPoints: 0,
        amountPaid: 0,
        
        createdAt: serverTimestamp(),
        bookedAt: serverTimestamp(),
        checkedInAt: serverTimestamp(),
        
        source: patientForm.source || 'Walk-in',
        modeOfConsultation: patientForm.modeOfConsultation || 'In-Clinic',
        appointmentId: apptId
      });

      // Notify all HR users about this booking
      try {
        const qHr = query(collection(db, 'users'), where('role', '==', 'hr'));
        const snapHr = await getDocs(qHr);
        snapHr.forEach(async (docSnap) => {
          const hrUser = docSnap.data();
          await addDoc(collection(db, 'notifications'), {
            userId: hrUser.uid || docSnap.id,
            title: '📅 New Appointment Alert',
            body: `${patientForm.fullName} booked with Dr. ${patientForm.doctor} on ${finalAppDate} at ${patientForm.appointmentTime} (${patientForm.branch} Branch).`,
            type: 'new_booking_hr_alert',
            isRead: false,
            createdAt: serverTimestamp(),
            metadata: {
              appointmentId: apptId,
              patientName: patientForm.fullName,
              date: finalAppDate,
              timeSlot: patientForm.appointmentTime,
              branchName: `${patientForm.branch} Branch`
            }
          });
        });
      } catch (hrNotifErr) {
        console.warn("Error notifying HRs of new booking:", hrNotifErr);
      }

      setBookedPatientInfo({
        name: patientForm.fullName,
        doctor: patientForm.doctor,
        branch: `${patientForm.branch} Branch`
      });
      setShowBookingSuccess(true);

      setPatientForm({
        fullName: '',
        phone: '',
        email: '',
        source: 'Walk-in',
        modeOfConsultation: 'In-Clinic',
        subject: '',
        branch: '',
        doctor: '',
        appointmentDate: '',
        appointmentTime: '',
        patientId: '',
        registrationId: ''
      });
    } catch (err) {
      alert("Error booking appointment: " + err.message);
    }
  };

  return (
    <div style={{ maxWidth: '900px', margin: '0 auto', paddingBottom: '40px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
        <div style={{ backgroundColor: 'var(--primary-color)', borderRadius: '10px', padding: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <CalendarPlus size={24} color="#fff" />
        </div>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.3rem', fontWeight: '700', color: 'var(--text-main)' }}>Book Appointment</h2>
          <p style={{ margin: '2px 0 0 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>Schedule patient visits from HR Portal</p>
        </div>
      </div>

      <div style={{ position: 'relative', marginBottom: '20px', zIndex: 50 }}>
        <div style={{ display: 'flex', alignItems: 'center', backgroundColor: '#fff', borderRadius: '8px', padding: '6px 12px', border: '1px solid var(--border-color)' }}>
          <Search size={18} color="var(--text-muted)" style={{ margin: '0 8px' }} />
          <input
            type="text"
            placeholder="Search existing patients to prefill..."
            value={globalSearchText}
            onChange={handleSearchPatient}
            style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', fontSize: '0.85rem', color: 'var(--text-main)' }}
          />
          {isSearchingGlobal && <span style={{ color: 'var(--primary-color)', fontSize: '0.75rem', fontWeight: '600', marginRight: '12px' }}>Searching...</span>}
          {globalSearchText.length > 0 && (
            <button type="button" onClick={() => { setGlobalSearchText(''); setGlobalSearchResults([]); }} style={{ background: 'none', border: 'none', cursor: 'pointer', marginRight: '12px' }}>
              <X size={18} color="var(--text-muted)" />
            </button>
          )}
        </div>

        {globalSearchResults.length > 0 && (
          <div style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, backgroundColor: '#fff', borderRadius: '8px', boxShadow: '0 10px 25px rgba(0,0,0,0.1)', overflow: 'hidden', border: '1px solid var(--border-color)', maxHeight: '250px', overflowY: 'auto' }}>
            {globalSearchResults.map((patient) => (
              <div
                key={patient.id}
                onClick={() => {
                  setPatientForm({
                    ...patientForm,
                    fullName: patient.fullName || '',
                    phone: patient.phone || '',
                    email: patient.email || '',
                    source: patient.source || 'Walk-in',
                    patientId: patient.id || '',
                    registrationId: patient.registrationId || patient.regId || ''
                  });
                  setGlobalSearchText('');
                  setGlobalSearchResults([]);
                }}
                style={{ padding: '10px 16px', display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', borderBottom: '1px solid #f1f5f9' }}
              >
                <div style={{ width: '30px', height: '30px', borderRadius: '50%', backgroundColor: 'rgba(14,165,233,0.1)', color: 'var(--primary-color)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', fontSize: '0.8rem' }}>
                  {(patient.fullName || 'P').substring(0, 2).toUpperCase()}
                </div>
                <div>
                  <div style={{ fontWeight: '600', color: 'var(--text-main)', fontSize: '0.8rem' }}>{patient.fullName}</div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>
                    {patient.phone} • Branch: {patient.branchName || 'Unknown'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ backgroundColor: '#fff', borderRadius: '12px', padding: '24px', border: '1px solid var(--border-color)' }}>
        <form onSubmit={handleRegisterPatient}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
            <User size={18} color="var(--primary-color)" />
            <span style={{ fontSize: '0.95rem', fontWeight: '600', color: 'var(--text-main)' }}>Patient Information</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
            <div>
              <label style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--text-main)', marginBottom: '4px', display: 'block' }}>Patient Name</label>
              <input
                type="text"
                required
                className="glass-input"
                style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }}
                value={patientForm.fullName}
                onChange={e => setPatientForm({ ...patientForm, fullName: e.target.value })}
              />
            </div>
            <div>
              <label style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--text-main)', marginBottom: '4px', display: 'block' }}>Phone Number</label>
              <input
                type="tel"
                required
                className="glass-input"
                style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }}
                value={patientForm.phone}
                onChange={e => setPatientForm({ ...patientForm, phone: e.target.value })}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '24px' }}>
            <div>
              <label style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--text-main)', marginBottom: '4px', display: 'block' }}>Email Address</label>
              <input
                type="email"
                className="glass-input"
                style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }}
                value={patientForm.email}
                onChange={e => setPatientForm({ ...patientForm, email: e.target.value })}
              />
            </div>
            <div>
              <label style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--text-main)', marginBottom: '4px', display: 'block' }}>Subject / Complaint</label>
              <input
                type="text"
                className="glass-input"
                style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }}
                value={patientForm.subject}
                onChange={e => setPatientForm({ ...patientForm, subject: e.target.value })}
              />
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
            <Calendar size={18} color="var(--primary-color)" />
            <span style={{ fontSize: '0.95rem', fontWeight: '600', color: 'var(--text-main)' }}>Appointment Details</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
            <div>
              <label style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--text-main)', marginBottom: '4px', display: 'block' }}>Select Branch</label>
              <div style={{ border: '1px solid var(--border-color)', borderRadius: '8px', height: '42px', display: 'flex', alignItems: 'center' }}>
                <CustomSelect
                  value={patientForm.branch}
                  onChange={val => setPatientForm({ ...patientForm, branch: val, doctor: '', appointmentTime: '' })}
                  placeholder="-- Select Branch --"
                  options={['KPHB', 'Chandnagar', 'Nallagandla', 'Dilshuknagar'].map(b => ({ value: b, label: `${b} Branch` }))}
                />
              </div>
            </div>
            <div>
              <label style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--text-main)', marginBottom: '4px', display: 'block' }}>Select Doctor</label>
              <div style={{ border: '1px solid var(--border-color)', borderRadius: '8px', height: '42px', display: 'flex', alignItems: 'center' }}>
                <CustomSelect
                  value={patientForm.doctor}
                  disabled={!patientForm.branch}
                  onChange={val => setPatientForm({ ...patientForm, doctor: val, appointmentTime: '' })}
                  placeholder="-- Select Doctor --"
                  options={doctors.filter(d => {
                    if (!patientForm.branch) return false;
                    const cleanName = d.name.toLowerCase().replace('dr. ', '').replace('dr ', '').trim();
                    const sched = DOCTOR_SCHEDULES[d.name] || Object.values(DOCTOR_SCHEDULES).find((v, idx) => Object.keys(DOCTOR_SCHEDULES)[idx].toLowerCase().replace('dr. ', '').replace('dr ', '').trim() === cleanName);
                    return sched ? sched.branches.some(b => normalizeBranchName(b) === normalizeBranchName(patientForm.branch)) : true;
                  }).map(d => ({ value: d.name, label: d.name }))}
                />
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '24px' }}>
            <div>
              <label style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--text-main)', marginBottom: '4px', display: 'block' }}>Appointment Date</label>
              <input
                type="date"
                required
                className="glass-input"
                style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }}
                value={patientForm.appointmentDate}
                onChange={e => setPatientForm({ ...patientForm, appointmentDate: e.target.value, appointmentTime: '' })}
              />
            </div>
            <div>
              <label style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--text-main)', marginBottom: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Select Slot</span>
                {patientForm.doctor && patientForm.branch && patientForm.appointmentDate && (
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <span onClick={async () => {
                      let firstTime = '10:00 AM';
                      if (availableSlots.length > 0) firstTime = availableSlots[0];
                      const match = firstTime.match(/(\d+):(\d+)\s*(AM|PM)/i);
                      if (match) {
                        let hours = parseInt(match[1], 10);
                        const minutes = parseInt(match[2], 10);
                        const ampm = match[3].toUpperCase();
                        if (ampm === 'PM' && hours < 12) hours += 12;
                        if (ampm === 'AM' && hours === 12) hours = 0;
                        let totalMin = hours * 60 + minutes - 15;
                        let newH = Math.floor(totalMin / 60) % 24;
                        let newM = totalMin % 60;
                        let newAmpm = newH >= 12 ? 'PM' : 'AM';
                        let displayH = newH > 12 ? newH - 12 : (newH === 0 ? 12 : newH);
                        const newSlot = `${displayH.toString().padStart(2, '0')}:${newM.toString().padStart(2, '0')} ${newAmpm}`;
                        
                        try {
                          const docObj = doctors.find(d => d.name === patientForm.doctor);
                          const doctorId = docObj?.id || patientForm.doctor;
                          const targetBranch = normalizeBranchName(patientForm.branch);
                          const dateString = patientForm.appointmentDate;
                          const qExtra = query(collection(db, 'extra_slots'), where('doctorId', '==', doctorId), where('dateString', '==', dateString));
                          const snap = await getDocs(qExtra);
                          let docRefToUpdate = null;
                          snap.forEach(d => {
                            if (normalizeBranchName(d.data().branchName || d.data().branchId) === targetBranch) docRefToUpdate = d.ref;
                          });
                          if (docRefToUpdate) {
                            await updateDoc(docRefToUpdate, { slots: [...new Set([...(docRefToUpdate.data().slots || []), newSlot])] });
                          } else {
                            await addDoc(collection(db, 'extra_slots'), { doctorId, branchName: targetBranch, dateString, slots: [newSlot] });
                          }
                          setAvailableSlots(prev => {
                            const combined = [...new Set([...prev, newSlot])];
                            combined.sort((a,b) => {
                              const pm = t => { const m = t.match(/(\d+):(\d+)\s*(AM|PM)/i); if(!m)return 0; let h=parseInt(m[1],10), min=parseInt(m[2],10); if(m[3].toUpperCase()==='PM'&&h<12)h+=12; if(m[3].toUpperCase()==='AM'&&h===12)h=0; return h*60+min; };
                              return pm(a) - pm(b);
                            });
                            return combined;
                          });
                        } catch(e) { console.error(e); }
                      }
                    }} style={{ color: 'var(--primary-color)', cursor: 'pointer', fontWeight: '700' }}>+ Before</span>
                    
                    <span onClick={async () => {
                      let lastTime = '08:00 PM';
                      if (availableSlots.length > 0) lastTime = availableSlots[availableSlots.length - 1];
                      const match = lastTime.match(/(\d+):(\d+)\s*(AM|PM)/i);
                      if (match) {
                        let hours = parseInt(match[1], 10);
                        const minutes = parseInt(match[2], 10);
                        const ampm = match[3].toUpperCase();
                        if (ampm === 'PM' && hours < 12) hours += 12;
                        if (ampm === 'AM' && hours === 12) hours = 0;
                        let totalMin = hours * 60 + minutes + 15;
                        let newH = Math.floor(totalMin / 60) % 24;
                        let newM = totalMin % 60;
                        let newAmpm = newH >= 12 ? 'PM' : 'AM';
                        let displayH = newH > 12 ? newH - 12 : (newH === 0 ? 12 : newH);
                        const newSlot = `${displayH.toString().padStart(2, '0')}:${newM.toString().padStart(2, '0')} ${newAmpm}`;
                        
                        try {
                          const docObj = doctors.find(d => d.name === patientForm.doctor);
                          const doctorId = docObj?.id || patientForm.doctor;
                          const targetBranch = normalizeBranchName(patientForm.branch);
                          const dateString = patientForm.appointmentDate;
                          const qExtra = query(collection(db, 'extra_slots'), where('doctorId', '==', doctorId), where('dateString', '==', dateString));
                          const snap = await getDocs(qExtra);
                          let docRefToUpdate = null;
                          snap.forEach(d => {
                            if (normalizeBranchName(d.data().branchName || d.data().branchId) === targetBranch) docRefToUpdate = d.ref;
                          });
                          if (docRefToUpdate) {
                            await updateDoc(docRefToUpdate, { slots: [...new Set([...(docRefToUpdate.data().slots || []), newSlot])] });
                          } else {
                            await addDoc(collection(db, 'extra_slots'), { doctorId, branchName: targetBranch, dateString, slots: [newSlot] });
                          }
                          setAvailableSlots(prev => {
                            const combined = [...new Set([...prev, newSlot])];
                            combined.sort((a,b) => {
                              const pm = t => { const m = t.match(/(\d+):(\d+)\s*(AM|PM)/i); if(!m)return 0; let h=parseInt(m[1],10), min=parseInt(m[2],10); if(m[3].toUpperCase()==='PM'&&h<12)h+=12; if(m[3].toUpperCase()==='AM'&&h===12)h=0; return h*60+min; };
                              return pm(a) - pm(b);
                            });
                            return combined;
                          });
                        } catch(e) { console.error(e); }
                      }
                    }} style={{ color: 'var(--primary-color)', cursor: 'pointer', fontWeight: '700' }}>+ After</span>
                  </div>
                )}
              </label>
              <div style={{ border: '1px solid var(--border-color)', borderRadius: '8px', height: '42px', display: 'flex', alignItems: 'center' }}>
                <CustomSelect
                  value={patientForm.appointmentTime}
                  disabled={availableSlots.length === 0}
                  onChange={val => setPatientForm({ ...patientForm, appointmentTime: val })}
                  placeholder={availableSlots.length === 0 ? "No Slots Available" : "-- Select Slot --"}
                  options={availableSlots.map(s => ({ value: s, label: s }))}
                />
              </div>
            </div>
          </div>

          <button type="submit" className="btn-primary" style={{ width: '100%', padding: '12px', fontSize: '0.9rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
            <CalendarPlus size={18} /> Book Appointment & Confirm
          </button>
        </form>
      </div>

      {showBookingSuccess && bookedPatientInfo && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000 }}>
          <div className="glass-panel" style={{ padding: '30px', maxWidth: '400px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
            <div style={{ width: '60px', height: '60px', borderRadius: '50%', backgroundColor: 'rgba(16,185,129,0.1)', color: '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <CheckCircle size={36} />
            </div>
            <h3 style={{ margin: 0 }}>Appointment Confirmed!</h3>
            <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: '1.4' }}>
              Appointment successfully booked for <strong style={{ color: 'var(--text-main)' }}>{bookedPatientInfo.name}</strong> with <strong style={{ color: 'var(--text-main)' }}>{bookedPatientInfo.doctor}</strong> at <strong style={{ color: 'var(--text-main)' }}>{bookedPatientInfo.branch}</strong>.
            </p>
            <button className="btn-primary" onClick={() => setShowBookingSuccess(false)} style={{ width: '100%', padding: '10px' }}>
              Great, Thank You
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
