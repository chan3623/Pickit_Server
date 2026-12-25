<div align="center">

# Pickit Server

**팝업스토어 예약 플랫폼의 백엔드 API**

고객은 팝업스토어를 찾아 날짜와 회차별로 예약하고, 운영자는 팝업 등록부터 방문 처리까지 관리합니다.

![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![TypeORM](https://img.shields.io/badge/TypeORM-0.3-FE0803)
![Socket.IO](https://img.shields.io/badge/Socket.IO-4-010101?logo=socketdotio&logoColor=white)

<img src="docs/images/home.jpg" width="720" alt="Pickit 홈 화면">

</div>

## 1. 프로젝트 개요

| 항목 | 내용 |
| --- | --- |
| 기간 | 2026.01.28 – 2026.03.17 (약 7주) |
| 내 역할 | **백엔드 전체**, 프론트엔드 대부분 ([chan3623](https://github.com/chan3623)) |
| 규모 | REST API 22개, DB 테이블 7개 |
| 관련 저장소 | [Pickit_Client](https://github.com/chan3623/Pickit_Client) (React 화면) |

## 2. 주요 기능

| 회차별 예약 | 예약 관리 |
| --- | --- |
| <img src="docs/images/reservation.jpg" alt="회차별 예약 화면"> | <img src="docs/images/manage.jpg" alt="운영자 예약 관리 화면"> |

- **예약**: 요일마다 다른 운영시간, 회차 간격, 정원을 적용하고 정원을 넘는 예약은 서버에서 거절합니다.
- **팝업 관리**: 등록, 수정, 조기 종료, 운영 취소를 제공합니다. 운영을 취소하면 남은 예약을 한 번에 취소하고 예약자에게 알립니다.
- **예약 관리**: 날짜별 통계와 예약자 검색, 방문·미방문 처리를 제공합니다.
- **실시간 알림**: 알림을 DB에 저장한 뒤 Socket.IO로 보내, 접속 중이 아니어도 나중에 확인할 수 있습니다.
- **인증과 권한**: JWT 액세스·리프레시 토큰을 쓰고, 공개 API를 뺀 모든 요청에 로그인을 요구합니다.

화면의 팝업, 계정, 예약은 시연용 가상 데이터입니다.

## 3. 기술 스택

| 영역 | 사용 기술 |
| --- | --- |
| 서버 | NestJS 11, TypeScript |
| 데이터베이스 | PostgreSQL, TypeORM |
| 인증 | JWT, bcrypt |
| 실시간 | Socket.IO |
| 검증·로그 | class-validator, Joi, Winston (날짜별 저장, 30일 보관) |

## 4. 시스템 구조

```mermaid
flowchart LR
    C["React 화면"] -- "REST" --> G["JWT 가드 · 역할 가드"]
    G --> S["Popup · Auth · User"]
    S --> DB[("PostgreSQL")]
    S --> F["uploads/ 팝업 포스터"]
    S --> N["Notification Gateway"]
    N -- "WebSocket" --> C
```

```mermaid
erDiagram
    User ||--o{ Popup : "운영"
    Popup ||--o{ PopupDayInfo : "요일별 운영 정보"
    Popup ||--o{ PopupReservation : "회차"
    PopupReservation ||--o{ PopupReservationInfo : "예약자"
    User ||--o{ PopupReservationInfo : "예약"
```

회차(`PopupReservation`)와 예약자(`PopupReservationInfo`)를 나눴습니다. 예약할 때 예약자 행을 모두 합산하지 않고 회차 한 행의 `currentCount`만 확인하면 됩니다. 이 밖에 알림(`Notifications`)과 활동 기록(`ActionLog`) 테이블이 있습니다.

## 5. 문제 해결

### 동시에 예약해도 정원 지키기

- **문제**: 서버가 정원을 확인하지 않았고, 첫 예약이 동시에 들어오면 같은 회차를 중복 생성하다 500 오류가 났습니다.
- **해결**: 회차 생성은 중복이면 무시하고, 정원 확인과 인원 증가를 조건부 `UPDATE` 하나로 합쳤습니다.

```sql
UPDATE popup_reservation
SET "currentCount" = "currentCount" + :count
WHERE id = :id AND "currentCount" + :count <= :capacity;
```

### 요청이 몰릴 때 서버가 멈추는 문제

- **문제**: 이후 예약 트랜잭션 안에 알림과 활동 로그 저장을 추가하면서, 요청 하나가 DB 연결을 두 개씩 기다리게 됐습니다. 동시 요청이 연결 수(기본 10개)를 넘으면 서로를 기다리다 멈췄습니다.
- **해결**: 활동 로그는 같은 트랜잭션의 연결로 저장하고, 알림은 커밋한 뒤에 보내도록 바꿨습니다.

**측정 결과** (정원 30명 회차에 1명 예약 100건을 동시에 요청)

| 버전 | 결과 |
| --- | --- |
| 정원 처리 전 (`46f53bf`) | 최대 89명까지 예약되거나 대부분 500 오류 |
| 조건부 UPDATE 적용 (`a7d49e3`) | 5회 모두 30명 예약, 70건 거절 |
| 알림·로그 추가 후 (`5933c29`) | 100건 모두 응답 없음 |
| 연결 문제 해결 (`5bbc4dc`) | 5회 모두 30명 예약, 70건 거절 |

로컬 환경에서 매번 새 회차로 측정했습니다.

### 역할뿐 아니라 소유자까지 확인하기

- **문제**: 운영자 역할만 확인하고 누구의 팝업인지는 보지 않아, 다른 운영자의 팝업을 수정하거나 예약 상태를 바꿀 수 있었습니다.
- **해결**: 팝업 수정과 방문 처리에서 로그인한 운영자의 팝업인지 함께 조회하고, 아니면 거절하도록 바꿨습니다.

### 내 예약이 취소되지 않는 문제

- **문제**: 예약 목록이 예약 ID 대신 회차 ID를 내려주어, 두 값이 다르면 취소가 실패했습니다.
- **해결**: 목록에 예약 ID를 담았습니다. 취소하면 자리가 다시 열려 다른 고객이 예약할 수 있습니다.

## 6. 실행 방법

Node.js 20 이상과 PostgreSQL이 필요합니다.

```bash
git clone https://github.com/chan3623/Pickit_Server.git
cd Pickit_Server
npm install
```

프로젝트 루트에 `.env` 파일을 만듭니다.

```env
PORT=3000
HASH_ROUNDS=10
DB_TYPE=postgres
DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=your_user
DB_PASSWORD=your_password
DB_DATABASE=your_database
ACCESS_TOKEN_SECRET=your_secret
REFRESH_TOKEN_SECRET=your_secret
CLIENT_URL=http://localhost:5173
```

> 현재는 두 토큰의 비밀키를 같은 값으로 설정해야 로그인이 필요한 API가 동작합니다. ([7. 한계와 개선 계획](#7-한계와-개선-계획) 참고)

```bash
npm run start:dev
```

테이블은 서버를 처음 실행할 때 자동으로 만들어집니다.

## 7. 한계와 개선 계획

| 한계 | 개선 계획 |
| --- | --- |
| 액세스 토큰도 리프레시용 비밀키로 검증함 | 토큰 종류에 맞는 비밀키로 검증 |
| 토큰을 재발급해도 이전 리프레시 토큰이 유효함 (bcrypt가 앞 72바이트만 비교) | SHA-256 해시로 비교 |
| 기본 단위 테스트가 의존성 설정 문제로 실패함 | 예약과 인증을 중심으로 테스트 정비 |
| 테이블 변경을 `synchronize`에 맡김 | 마이그레이션으로 전환 |

## 8. 상세 자료

### API 목록

| 방식 | 주소 | 설명 | 권한 |
| --- | --- | --- | --- |
| POST | `/user` | 고객 가입 | 공개 |
| POST | `/user/admin` | 운영자 가입 | 공개 |
| GET | `/user/me` | 내 정보 | 로그인 |
| POST | `/auth/login` | 로그인 | 공개 |
| POST | `/auth/logout` | 로그아웃 | 로그인 |
| POST | `/auth/refresh` | 토큰 재발급 | 리프레시 토큰 |
| GET | `/popup` | 팝업 목록 (커서, 상태, 검색어) | 공개 |
| GET | `/popup/random` | 홈 슬라이드용 무작위 팝업 | 공개 |
| GET | `/popup/detail/:id` | 팝업 상세 | 공개 |
| GET | `/popup/reservation/:id` | 회차별 예약 현황 | 공개 |
| GET | `/popup/reservation` | 내 예약 목록 | 로그인 |
| POST | `/popup/reservation` | 예약 | 로그인 |
| PATCH | `/popup/cancel-user` | 내 예약 취소 | 로그인 |
| GET | `/popup/manager` | 내가 운영하는 팝업 | 로그인 |
| GET | `/popup/reservationManage/:id` | 예약 통계와 예약자 목록 | 로그인 (본인 팝업) |
| POST | `/popup` | 팝업 등록 (이미지 포함) | 운영자 |
| PATCH | `/popup` | 팝업 수정 | 운영자 (본인 팝업) |
| PATCH | `/popup/reservation-status` | 방문·미방문 처리 | 운영자 (본인 팝업) |
| PATCH | `/popup/early-close` | 조기 종료 | 운영자 (본인 팝업) |
| PATCH | `/popup/cancel-popup` | 운영 취소 | 운영자 (본인 팝업) |
| GET | `/notifications` | 내 알림 목록 | 로그인 |
| PATCH | `/notifications/:id` | 알림 읽음 처리 | 로그인 |

### 폴더 구조

```text
src/
├─ popup/          # 팝업, 회차, 예약
├─ auth/           # 로그인, 토큰 발급과 검증
├─ user/           # 가입, 내 정보
├─ notifications/  # 알림 저장과 Socket.IO 전송
├─ action-log/     # 활동 기록
├─ common/         # 가드, 인터셉터, 예외 필터, 로그 설정
└─ database/       # TypeORM 데이터 소스
```
