# npm 배포 체크리스트

## 1. 로컬 버전과 배포본 구분

배포 전에 `npm view commercial-license-skill@<version>`으로 해당 버전의 게시 여부를 확인합니다. 설치 검증에는 버전을 명시합니다.

공개 npm 레지스트리에서 `commercial-license-skill` 이름 사용 가능 여부를 배포 직전에 확인합니다. 이미 사용 중이면 scope를 사용합니다.

```json
{
  "name": "@YOUR_NPM_SCOPE/commercial-license-skill"
}
```

## 2. 저장소와 메타데이터 확인

다음 파일의 저장소 주소가 실제 배포 대상과 일치하는지 확인합니다. 기존 `Aminoragit` 값을 임의의 placeholder로 간주해 바꾸지 않습니다.

- `package.json`
- `src/scan.mjs`
- `.claude-plugin/plugin.json`

## 3. 검증

```bash
npm test
npm run docs:check
npm run pack:check
node ./bin/commercial-license-skill.mjs install --project --frameworks universal --dry-run
node ./bin/commercial-license-skill.mjs scan ./test/fixtures/node-risk --format human --no-snippets --allowed-licenses MIT
```

패키지의 버전·스킬 메타데이터·플러그인 메타데이터를 함께 맞추고, tarball 안에 실행 파일·src·스킬 참조 문서·README 이미지가 포함되는지 확인합니다. 테스트 fixture와 로컬 검증 산출물은 배포하지 않습니다. 자세한 검증 범위는 [검토 기록](REVIEW.md)을 참고하세요.

## 4. 태그 기준 정식 배포

정식 배포에는 npm 신뢰 게시자를 사용합니다. npm의 GitHub Actions 설정에는 소유자 `Aminoragit`, 저장소 `commercial-license-skill`, 워크플로 파일 `publish.yml`, 환경 `npm-release`를 지정하고 직접 게시 권한을 부여합니다. [npm 신뢰 게시자 설정](https://docs.npmjs.com/trusted-publishers/).

검증을 통과한 커밋에 `package.json` 버전과 일치하는 정식 태그를 만들고 원격에 올립니다. GitHub Actions는 Windows와 Linux에서 배포본을 검사하고 Linux에서 검증한 tarball을 provenance와 함께 npm `latest`에 게시합니다.

```bash
git tag -a v1.0.0 -m "commercial-license-skill 1.0.0"
git push origin refs/tags/v1.0.0
```

공개 레지스트리에서 Windows와 Linux에 각각 새로 설치해 CLI 버전, 라이선스 판정 및 종료 코드, 스킬 설치 경로를 확인합니다. 공개 `dist.integrity`를 워크플로의 SHA-512와 대조하고 npm provenance가 같은 Git 태그와 커밋을 가리키는지 확인합니다.

## 5. GitHub 릴리스 권장 항목

- `commercial-license-skill-<version>.tgz`
- SHA-256 체크섬
- 변경 이력
- 지원 프레임워크 표
- 법률 자문이 아닌 엔지니어링 선별 도구라는 고지


