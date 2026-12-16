// Email para confirmar el alta desde la web del hotel.
import {
  Body,
  Button,
  Container,
  Head,
  Html,
  Section,
  Text,
} from "react-email";
import { readableOn } from "@/domain/booking-engine/settings";

const text = {
  fontFamily: "Arial, Helvetica, sans-serif",
  fontSize: 16,
  lineHeight: "25px",
  color: "#1c1917",
};

export function SignupEmail({
  hotel,
  color,
  firstName,
  link,
}: {
  hotel: string;
  color: string;
  firstName: string;
  link: string;
}) {
  return (
    <Html lang="es-AR">
      <Head />
      <Body style={{ margin: 0, backgroundColor: "#f5f5f4" }}>
        <Container
          style={{
            maxWidth: 600,
            margin: "0 auto",
            backgroundColor: "#ffffff",
            padding: 24,
          }}
        >
          <Text style={text}>{firstName ? `Hola ${firstName},` : "Hola,"}</Text>
          <Text style={text}>
            Pediste recibir novedades y propuestas de {hotel}. Tocá el botón
            para confirmar que esta casilla es tuya.
          </Text>
          <Section style={{ margin: "8px 0 16px" }}>
            <Button
              href={link}
              style={{
                ...text,
                fontWeight: 700,
                backgroundColor: color,
                color: readableOn(color),
                padding: "14px 24px",
                borderRadius: 8,
              }}
            >
              Confirmar mi email
            </Button>
          </Section>
          <Text style={{ ...text, fontSize: 13, color: "#57534e" }}>
            Si no fuiste vos, no hagas nada: no te vamos a escribir.
          </Text>
        </Container>
      </Body>
    </Html>
  );
}
