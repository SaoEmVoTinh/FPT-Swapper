import {
  AcademicClass,
  Campus,
  ConversationItem,
  Course,
  DiscoverCard,
  MatchItem,
  MessageItem,
  NotificationItem,
  Semester,
  StudentProfile,
  SwapRequest,
} from "@/types";

import { FPT_COURSES } from "./fpt-courses";

export function normalizeCampusName(raw?: string | null): string {
  if (!raw) return "Hà Nội";
  const cleaned = raw
    .replace(/^FPTU\s+/i, "")
    .replace(/^FPT\s+/i, "")
    .replace(/\s*\(Hòa Lạc\)/gi, "")
    .replace(/\s*\(Hà Nội\)/gi, "")
    .trim();
  if (/^hòa lạc$/i.test(cleaned) || /^hoa lac$/i.test(cleaned)) {
    return "Hà Nội";
  }
  return cleaned || "Hà Nội";
}

export const DEMO_CAMPUSES: Campus[] = [
  { id: "campus-hl", code: "HN", name: "Hà Nội" },
  { id: "campus-dn", code: "DN", name: "Đà Nẵng" },
  { id: "campus-hcm", code: "HCM", name: "TP. Hồ Chí Minh" },
  { id: "campus-qn", code: "QN", name: "Quy Nhơn" },
  { id: "campus-ct", code: "CT", name: "Cần Thơ" },
];

export const DEMO_SEMESTERS: Semester[] = [
  { id: "sem-sp27", code: "SP2027", name: "Spring 2027", isActive: true },
  { id: "sem-su27", code: "SU2027", name: "Summer 2027", isActive: false },
];

export const DEMO_COURSES: Course[] = FPT_COURSES;

export const DEMO_CLASSES: AcademicClass[] = [
  {
    id: "cls-mai-01",
    code: "AI21A01",
    courseId: "crs-mai391",
    semesterId: "sem-sp27",
    campusId: "campus-hl",
    lecturer: "",
    isSwappable: true,
    schedules: [
      { id: "s1", dayOfWeek: "Thứ 2 & Thứ 4", slot: "Slot 1 (07:00 - 09:15)", room: "" },
    ],
  },
  {
    id: "cls-mai-02",
    code: "AI21A02",
    courseId: "crs-mai391",
    semesterId: "sem-sp27",
    campusId: "campus-hl",
    lecturer: "",
    isSwappable: true,
    schedules: [
      { id: "s2", dayOfWeek: "Thứ 2 & Thứ 4", slot: "Slot 3 (12:30 - 14:45)", room: "" },
    ],
  },
  {
    id: "cls-mkt-03",
    code: "MKT1903",
    courseId: "crs-mkt201",
    semesterId: "sem-sp27",
    campusId: "campus-hl",
    lecturer: "",
    isSwappable: true,
    schedules: [
      { id: "s3", dayOfWeek: "Thứ 3 & Thứ 5", slot: "Slot 2 (09:30 - 11:45)", room: "" },
    ],
  },
  {
    id: "cls-prj-01",
    code: "SE1801",
    courseId: "crs-prj301",
    semesterId: "sem-sp27",
    campusId: "campus-hl",
    lecturer: "",
    isSwappable: true,
    schedules: [
      { id: "s4", dayOfWeek: "Thứ 3 & Thứ 5", slot: "Slot 1 (07:00 - 09:15)", room: "" },
    ],
  },
  {
    id: "cls-prj-02",
    code: "SE1802",
    courseId: "crs-prj301",
    semesterId: "sem-sp27",
    campusId: "campus-hl",
    lecturer: "",
    isSwappable: true,
    schedules: [
      { id: "s5", dayOfWeek: "Thứ 2 & Thứ 4", slot: "Slot 4 (15:00 - 17:15)", room: "" },
    ],
  },
];

export const GUEST_STUDENT: StudentProfile = {
  id: "guest",
  fullName: "Khách (Chưa đăng nhập)",
  studentCode: "GUEST",
  email: "Chưa đăng nhập",
  campusId: "campus-hl",
  campusName: "Hà Nội",
  major: "Chưa cập nhật",
  className: "AI21A01",
  role: "STUDENT",
};

export const DEMO_STUDENT: StudentProfile = GUEST_STUDENT;

export const DEMO_REQUESTS: SwapRequest[] = [
  {
    id: "req-1",
    studentId: "stu-me",
    semesterId: "sem-sp27",
    semesterName: "Spring 2027",
    courseId: "crs-mai391",
    courseCode: "MAI391",
    courseName: "Mathematics for Machine Learning",
    currentClassId: "cls-mai-01",
    currentClassCode: "AI21A01",
    currentScheduleText: "Thứ 2 & Thứ 4 • Slot 1 (07:00 - 09:15)",
    targetClassId: "cls-mai-02",
    targetClassCode: "AI21A02",
    targetScheduleText: "Thứ 2 & Thứ 4 • Slot 3 (12:30 - 14:45)",
    note: "Mình bị trùng lịch thực tập buổi sáng nên cần chuyển sang AI21A02.",
    expiresAt: "2027-02-15",
    status: "ACTIVE",
    createdAt: "2026-11-24T08:30:00Z",
  },
  {
    id: "req-2",
    studentId: "stu-me",
    semesterId: "sem-sp27",
    semesterName: "Spring 2027",
    courseId: "crs-prj301",
    courseCode: "PRJ301",
    courseName: "Java Web Application Development",
    currentClassId: "cls-prj-01",
    currentClassCode: "SE1801",
    currentScheduleText: "Thứ 3 & Thứ 5 • Slot 1 (07:00 - 09:15)",
    targetClassId: "cls-prj-02",
    targetClassCode: "SE1802",
    targetScheduleText: "Thứ 2 & Thứ 4 • Slot 4 (15:00 - 17:15)",
    note: "Muốn học cùng nhóm bạn ở SE1802.",
    expiresAt: "2027-02-10",
    status: "PAUSED",
    createdAt: "2026-11-22T14:10:00Z",
  },
];

export const DEMO_DISCOVER_CARDS: DiscoverCard[] = [
  {
    requestId: "req-cand-1",
    studentDisplayName: "Trần Bảo Ngọc",
    studentCodeMasked: "HE18****",
    studentClassName: "AI21A02",
    campusName: "Hà Nội",
    major: "Artificial Intelligence",
    semesterName: "Spring 2027",
    courseCode: "MAI391",
    courseName: "Mathematics for Machine Learning",
    currentClassCode: "AI21A02",
    currentScheduleText: "Thứ 2 & Thứ 4 • Slot 3 (12:30 - 14:45)",
    targetClassCode: "AI21A01",
    targetScheduleText: "Thứ 2 & Thứ 4 • Slot 1 (07:00 - 09:15)",
    note: "Mình muốn học buổi sáng cho đỡ trùng lịch chiều đi làm.",
    isReciprocalReady: true,
  },
  {
    requestId: "req-cand-2",
    studentDisplayName: "Lê Hoàng Phúc",
    studentCodeMasked: "HE17****",
    studentClassName: "SE1802",
    campusName: "Hà Nội",
    major: "Software Engineering",
    semesterName: "Spring 2027",
    courseCode: "PRJ301",
    courseName: "Java Web Application Development",
    currentClassCode: "SE1802",
    currentScheduleText: "Thứ 2 & Thứ 4 • Slot 4 (15:00 - 17:15)",
    targetClassCode: "SE1801",
    targetScheduleText: "Thứ 3 & Thứ 5 • Slot 1 (07:00 - 09:15)",
    note: "Đổi nhanh trong tuần này trước khi hết hạn đổi lớp.",
    isReciprocalReady: false,
  },
];

export const DEMO_MATCHES: MatchItem[] = [
  {
    id: "match-1",
    myRequestId: "req-1",
    partnerRequestId: "req-cand-99",
    partnerName: "Trịnh Trần Phương T",
    partnerCampus: "Hà Nội",
    courseCode: "MAI391",
    courseName: "Mathematics for Machine Learning",
    semesterName: "Spring 2027",
    myClassCode: "AI21A01",
    partnerClassCode: "AI21A02",
    status: "PENDING_CONFIRMATION",
    myConfirmed: false,
    partnerConfirmed: true,
    conversationId: "conv-1",
    createdAt: "2026-11-24T10:15:00Z",
  },
];

export const DEMO_CONVERSATIONS: ConversationItem[] = [
  {
    id: "conv-1",
    matchId: "match-1",
    partnerName: "Trịnh Trần Phương T",
    courseCode: "MAI391",
    myClassCode: "AI21A01",
    partnerClassCode: "AI21A02",
    matchStatus: "PENDING_CONFIRMATION",
    lastMessage: "Chào bạn, mình cũng đang cần đổi sang MAI391 - AI21A01 trong tuần này!",
    lastMessageAt: "10:20",
    unreadCount: 1,
  },
];

export const DEMO_MESSAGES: MessageItem[] = [
  {
    id: "msg-1",
    conversationId: "conv-1",
    senderId: "partner-1",
    clientMessageId: "cm-1",
    content: "Chào bạn, mình cũng đang cần đổi sang MKT201_01 trong tuần này!",
    createdAt: "10:20",
  },
  {
    id: "msg-2",
    conversationId: "conv-1",
    senderId: "guest",
    clientMessageId: "cm-2",
    content: "Tuyệt quá! Mình đã tạo request sẵn rồi, bạn check lịch giúp mình nhé.",
    createdAt: "10:22",
  },
];

export const DEMO_NOTIFICATIONS: NotificationItem[] = [
  {
    id: "notif-1",
    title: "Match mới cho môn MAI391!",
    body: "Bạn và Trịnh Trần Phương T đã cùng Like yêu cầu đổi lớp MAI391 - AI21A01 ⇄ MAI391 - AI21A02.",
    type: "MATCH",
    isRead: false,
    createdAt: "2 giờ trước",
    href: "/matches",
  },
  {
    id: "notif-2",
    title: "Tin nhắn mới từ Trịnh Trần Phương T",
    body: "Chào bạn, mình cũng đang cần đổi sang MAI391 - AI21A01 trong tuần này!",
    type: "MESSAGE",
    isRead: false,
    createdAt: "2 giờ trước",
    href: "/chat",
  },
  {
    id: "notif-3",
    title: "Nhắc nhở quy định đổi lớp",
    body: "FSwapper chỉ hỗ trợ kết nối. Sau khi Confirm, hai bạn hãy thực hiện thủ tục chính thức theo quy định của trường.",
    type: "SYSTEM",
    isRead: true,
    createdAt: "1 ngày trước",
  },
];
