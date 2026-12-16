// El email de campaña: los bloques que armó el hotel con su marca y el pie obligatorio (quién manda,
// por qué te llega, darse de baja). Lo usan igual el envío, la prueba y la vista previa.
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  render,
  Section,
  Text,
} from "react-email";
import { readableOn } from "@/domain/booking-engine/settings";
import { personalize, type Block } from "@/domain/email/content";
import type { EmailBrand } from "@/domain/email/settings";

export type EmailLinks = {
  /** Destino del botón `i`. */
  button: (i: number) => string;
  image: (path: string) => string;
  unsubscribe: string;
  preferences: string;
  view: string;
};

export type CampaignEmailProps = {
  brand: EmailBrand;
  subject: string;
  previewText: string;
  blocks: Block[];
  firstName: string | null;
  links: EmailLinks;
};

const font = "Arial, Helvetica, sans-serif";
const body = {
  fontFamily: font,
  fontSize: 16,
  lineHeight: "25px",
  color: "#1c1917",
  margin: "0 0 16px",
};
const small = {
  fontFamily: font,
  fontSize: 12,
  lineHeight: "18px",
  color: "#57534e",
  margin: "0 0 6px",
};

export function CampaignEmail({
  brand,
  subject,
  previewText,
  blocks,
  firstName,
  links,
}: CampaignEmailProps) {
  const t = (v: string) => personalize(v, firstName);
  const onColor = readableOn(brand.color);
  const button = (primary: boolean) => ({
    fontFamily: font,
    fontSize: 16,
    fontWeight: 700,
    padding: "14px 24px",
    borderRadius: 8,
    display: "inline-block",
    backgroundColor: primary ? brand.color : "#ffffff",
    color: primary ? onColor : "#1c1917",
    border: `1px solid ${primary ? brand.color : "#a8a29e"}`,
  });
  return (
    <Html lang="es-AR">
      <Head>
        <title>{t(subject)}</title>
        <meta name="color-scheme" content="light" />
      </Head>
      {previewText && <Preview>{t(previewText)}</Preview>}
      <Body style={{ margin: 0, backgroundColor: "#f5f5f4", fontFamily: font }}>
        <Container
          style={{
            maxWidth: 600,
            margin: "0 auto",
            backgroundColor: "#ffffff",
          }}
        >
          <Section
            style={{ backgroundColor: brand.color, padding: "18px 24px" }}
          >
            {brand.logoPath ? (
              <Img
                src={links.image(brand.logoPath)}
                alt={brand.hotel}
                height={44}
                style={{ display: "block" }}
              />
            ) : (
              <Text
                style={{
                  margin: 0,
                  fontFamily: font,
                  fontSize: 20,
                  fontWeight: 700,
                  color: onColor,
                }}
              >
                {brand.hotel}
              </Text>
            )}
          </Section>
          <Section style={{ padding: "24px 24px 8px" }}>
            {blocks.map((b, i) => {
              switch (b.type) {
                case "image":
                  return b.path ? (
                    <Img
                      key={i}
                      src={links.image(b.path)}
                      alt={t(b.alt)}
                      width={552}
                      style={{
                        width: "100%",
                        maxWidth: 552,
                        height: "auto",
                        borderRadius: 8,
                        margin: "0 0 20px",
                        display: "block",
                      }}
                    />
                  ) : null;
                case "heading":
                  return (
                    <Heading
                      key={i}
                      as="h1"
                      style={{
                        fontFamily: font,
                        fontSize: 24,
                        lineHeight: "31px",
                        margin: "0 0 14px",
                        color: "#1c1917",
                      }}
                    >
                      {t(b.text)}
                    </Heading>
                  );
                case "text":
                  return t(b.text)
                    .split(/\n{2,}/)
                    .map((p, n) => (
                      <Text
                        key={`${i}-${n}`}
                        style={{ ...body, whiteSpace: "pre-line" }}
                      >
                        {p}
                      </Text>
                    ));
                case "offer":
                  return (
                    <Section
                      key={i}
                      style={{
                        border: `2px solid ${brand.color}`,
                        borderRadius: 10,
                        padding: "18px 20px 4px",
                        margin: "0 0 20px",
                      }}
                    >
                      <Text
                        style={{
                          ...body,
                          fontSize: 19,
                          fontWeight: 700,
                          margin: "0 0 8px",
                        }}
                      >
                        {t(b.title)}
                      </Text>
                      {b.text && (
                        <Text style={{ ...body, margin: "0 0 12px" }}>
                          {t(b.text)}
                        </Text>
                      )}
                      {b.includes.map((x, n) => (
                        <Text key={n} style={{ ...body, margin: "0 0 8px" }}>
                          ✓ {x}
                        </Text>
                      ))}
                    </Section>
                  );
                case "button":
                case "whatsapp":
                  return (
                    <Section key={i} style={{ margin: "4px 0 18px" }}>
                      <Button
                        href={links.button(i)}
                        style={button(b.type === "button")}
                      >
                        {b.label}
                      </Button>
                    </Section>
                  );
              }
            })}
          </Section>
          <Section style={{ padding: "0 24px 24px" }}>
            <Hr style={{ borderColor: "#e7e5e4", margin: "8px 0 16px" }} />
            <Text style={small}>
              Te escribe {brand.hotel} porque aceptaste recibir nuestras
              novedades por email.
            </Text>
            {brand.legal.map((l) => (
              <Text key={l} style={small}>
                {l}
              </Text>
            ))}
            <Text style={{ ...small, marginTop: 12 }}>
              <Link
                href={links.unsubscribe}
                style={{ color: "#57534e", textDecoration: "underline" }}
              >
                Darme de baja
              </Link>
              {" · "}
              <Link
                href={links.preferences}
                style={{ color: "#57534e", textDecoration: "underline" }}
              >
                Elegir qué recibo
              </Link>
              {" · "}
              <Link
                href={links.view}
                style={{ color: "#57534e", textDecoration: "underline" }}
              >
                Ver en el navegador
              </Link>
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

export async function renderCampaign(
  p: CampaignEmailProps,
): Promise<{ subject: string; html: string; text: string }> {
  const el = <CampaignEmail {...p} />;
  const [html, text] = await Promise.all([
    render(el),
    render(el, { plainText: true }),
  ]);
  return { subject: personalize(p.subject, p.firstName), html, text };
}
