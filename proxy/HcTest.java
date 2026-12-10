import org.apache.http.client.methods.*;
import org.apache.http.impl.client.*;
import org.apache.http.util.EntityUtils;
public class HcTest {
  public static void main(String[] a) throws Exception {
    System.setProperty("https.proxyHost", "127.0.0.1");
    System.setProperty("https.proxyPort", "18080");
    System.setProperty("http.proxyHost", "127.0.0.1");
    System.setProperty("http.proxyPort", "18080");
    System.setProperty("java.net.preferIPv4Stack", "true");
    CloseableHttpClient hc = HttpClients.createSystem();
    HttpGet get = new HttpGet(a[0]);
    try (CloseableHttpResponse r = hc.execute(get)) {
      System.out.println("STATUS: " + r.getStatusLine());
      String body = EntityUtils.toString(r.getEntity());
      System.out.println("BODY len=" + body.length() + " head=" + body.substring(0, Math.min(60, body.length())));
    }
  }
}
