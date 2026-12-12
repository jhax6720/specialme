# SpecialME

과목 학습 및 PDF(한글 수식 포함) 문제 풀이 · AI 취약유형 분석 플랫폼입니다.

## 보안 구조 안내
- 모든 Supabase 테이블에 `RLS(Row Level Security)`가 활성화되어 있으며, `anon` 권한 정책이 존재하지 않습니다.
- 따라서 `anon` 키는 프론트엔드 코드에 넣지 않습니다. 브라우저에서 Supabase로 직접 접근할 수 없도록 차단하고, 모든 데이터 통신은 Vercel Serverless API(`/api/*`)에서 `SUPABASE_SERVICE_ROLE_KEY`로만 처리합니다.
- 오피셜 관리자 계정 아이디와 비밀번호는 저장소 내 어떤 파일에도 하드코딩하지 않으며, 로컬 `.env`로 1회 해시(`scrypt`) 등록한 뒤 `.env` 파일은 GitHub에 올리지 않습니다.

## 배포 및 초기 설정 순서

### 1. Supabase 테이블 생성
1. Supabase 프로젝트(`https://eahuqrytiyaqublnzrfz.supabase.co`)의 **SQL Editor**로 이동합니다.
2. `supabase/schema.sql` 파일 내용을 복사해 실행합니다.

### 2. 오피셜 계정 최초 1회 등록 (로컬 PC)
1. `.env.example`을 복사해 `.env` 파일을 만들고 아래 값을 채웁니다.
   - `SUPABASE_URL`: `https://eahuqrytiyaqublnzrfz.supabase.co` (기본 입력됨)
   - `SUPABASE_SERVICE_ROLE_KEY`: Supabase 대시보드 > Project Settings > API > `service_role` secret 키
   - `SESSION_SECRET`: 32자 이상의 무작위 문자열 (예: `openssl rand -hex 32`)
   - `GEMINI_API_KEY`: Google AI Studio에서 발급한 API 키
   - `OFFICIAL_ADMIN_ID` / `OFFICIAL_ADMIN_PASSWORD`: 사용할 오피셜 관리자 아이디와 비밀번호
2. 터미널에서 아래 명령어를 실행합니다.
```bash
npm install
npm run seed:admin
```
3. `.env` 파일은 `.gitignore`에 포함되어 있어 GitHub에 올라가지 않습니다.

### 3. GitHub 업로드 및 Vercel 배포
1. 이 폴더의 파일들을 GitHub 저장소에 푸시합니다.
2. Vercel에서 해당 GitHub 저장소를 Import 합니다.
3. Vercel **Project Settings > Environment Variables**에 아래 4개 변수를 등록합니다.
   - `SUPABASE_URL` = `https://eahuqrytiyaqublnzrfz.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY` = (Supabase service_role 키)
   - `SESSION_SECRET` = (32자 이상 랜덤 문자열)
   - `GEMINI_API_KEY` = (Gemini API 키)
4. Deploy(또는 Redeploy)를 실행하면 바로 배포됩니다.
